import { describe, expect, it } from 'vitest';
import {
  Transaction,
  fmtBRL, fmtBRLshort,
  isCashTransaction,
  daysInMonth, dateForDay,
  dayTotals, cumulativeBalance, balanceSeries, monthSummary,
} from './finance.data';

function tx(date: string, amount: number, over: Partial<Transaction> = {}): Transaction {
  return {
    date,
    day: Number(date.slice(8, 10)),
    amount,
    category: 'mercado',
    label: 'lancamento',
    status: 'done',
    ...over,
  };
}

describe('fmtBRL', () => {
  it('formata com 2 casas e separadores pt-BR', () => {
    expect(fmtBRL(1234.56)).toBe('R$ 1.234,56');
    expect(fmtBRL(0.5)).toBe('R$ 0,50');
  });

  it('negativo sempre carrega o sinal; positivo so com opts.sign', () => {
    expect(fmtBRL(-1234.56)).toBe('-R$ 1.234,56');
    expect(fmtBRL(1234.56, { sign: true })).toBe('+R$ 1.234,56');
    expect(fmtBRL(0, { sign: true })).toBe('R$ 0,00');
  });

  it('compactZero encurta apenas o zero', () => {
    expect(fmtBRL(0, { compactZero: true })).toBe('R$ 0');
    expect(fmtBRL(10, { compactZero: true })).toBe('R$ 10,00');
  });
});

describe('fmtBRLshort', () => {
  it('arredonda abaixo de mil e abrevia em k acima', () => {
    expect(fmtBRLshort(999.49)).toBe('R$ 999');
    expect(fmtBRLshort(1500)).toBe('R$ 1.5k');
    expect(fmtBRLshort(-2350)).toBe('-R$ 2.4k');
  });
});

describe('isCashTransaction', () => {
  it('compra no cartao nao e evento de caixa; o resto e', () => {
    expect(isCashTransaction(tx('2026-06-10', -50))).toBe(true);
    expect(isCashTransaction(tx('2026-06-10', -50, { cardId: null }))).toBe(true);
    expect(isCashTransaction(tx('2026-06-10', -50, { cardId: 'c1' }))).toBe(false);
  });
});

describe('calendario', () => {
  it('daysInMonth respeita meses curtos e ano bissexto', () => {
    expect(daysInMonth('2026-06')).toBe(30);
    expect(daysInMonth('2026-02')).toBe(28);
    expect(daysInMonth('2028-02')).toBe(29);
  });

  it('dateForDay zera a esquerda', () => {
    expect(dateForDay('2026-06', 5)).toBe('2026-06-05');
  });
});

describe('dayTotals', () => {
  it('separa entradas e saidas do dia e soma o liquido', () => {
    const txs = [
      tx('2026-06-10', 3000),
      tx('2026-06-10', -800),
      tx('2026-06-10', -200),
      tx('2026-06-11', -999), // outro dia, fora
      tx('2026-05-10', -999), // outro mes com mesmo dia, fora
    ];
    const totals = dayTotals(10, txs, '2026-06');
    expect(totals.income).toBe(3000);
    expect(totals.expense).toBe(-1000);
    expect(totals.net).toBe(2000);
    expect(totals.count).toBe(3);
  });
});

describe('cumulativeBalance', () => {
  const txs = [
    tx('2026-05-31', 5000), // saldo que vem do mes anterior
    tx('2026-06-05', -1000),
    tx('2026-06-10', -500),
    tx('2026-07-01', -9999), // futuro, nunca entra
  ];

  it('dia 0 e o saldo de abertura: tudo que aconteceu antes do mes', () => {
    expect(cumulativeBalance(0, txs, '2026-06')).toBe(5000);
  });

  it('acumula ate o dia, carregando o saldo anterior', () => {
    expect(cumulativeBalance(4, txs, '2026-06')).toBe(5000);
    expect(cumulativeBalance(5, txs, '2026-06')).toBe(4000);
    expect(cumulativeBalance(30, txs, '2026-06')).toBe(3500);
  });
});

describe('balanceSeries', () => {
  it('gera um ponto por dia partindo do saldo de abertura', () => {
    const txs = [
      tx('2026-05-31', 5000),
      tx('2026-06-05', -1000),
    ];
    const series = balanceSeries(txs, '2026-06', 12);

    expect(series).toHaveLength(30);
    expect(series[0]).toEqual({ day: 1, balance: 5000, realized: true });
    expect(series[4].balance).toBe(4000);
    expect(series[29].balance).toBe(4000);
  });

  it('marca como realizado apenas os dias ate hoje', () => {
    const series = balanceSeries([], '2026-06', 12);
    expect(series[11].realized).toBe(true);
    expect(series[12].realized).toBe(false);
  });
});

describe('monthSummary', () => {
  const txs = [
    tx('2026-05-31', 5000),                                  // saldo de abertura
    tx('2026-06-01', 3000),                                  // entrada realizada
    tx('2026-06-20', 2000, { status: 'scheduled' }),         // entrada futura: fora do inFlow
    tx('2026-06-05', -800),                                  // saida realizada
    tx('2026-06-15', -400, { status: 'scheduled' }),         // compromisso
    tx('2026-06-25', -300, { status: 'projected' }),         // projecao
  ];
  const summary = monthSummary(txs, '2026-06', 12);

  it('inFlow conta apenas entradas realizadas do mes', () => {
    expect(summary.inFlow).toBe(3000);
  });

  it('saidas sao separadas por status, sempre positivas', () => {
    expect(summary.outRealized).toBe(800);
    expect(summary.outCommitted).toBe(400);
    expect(summary.outProjected).toBe(300);
    expect(summary.spentTotal).toBe(800);
    expect(summary.plannedTotal).toBe(1500);
  });

  it('saldo de agora para no dia atual; saldo EOM inclui o mes inteiro', () => {
    // ate dia 12: 5000 + 3000 - 800
    expect(summary.balanceNow).toBe(7200);
    // mes cheio: 5000 + 3000 + 2000 - 800 - 400 - 300
    expect(summary.balanceEOM).toBe(8500);
  });

  it('plannedTotal nunca e zero (protege divisoes na UI)', () => {
    expect(monthSummary([], '2026-06', 12).plannedTotal).toBe(1);
  });
});
