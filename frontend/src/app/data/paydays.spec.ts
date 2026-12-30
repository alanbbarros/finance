import { describe, expect, it } from 'vitest';
import { CashEvent } from './cash-timeline';
import { cycleStart, dailySpending, paydayDates, paydayOutlook } from './paydays';

const ev = (id: string, date: string, amount: number, extra: Partial<CashEvent> = {}): CashEvent => ({
  id,
  date,
  day: Number(date.slice(8, 10)),
  amount,
  category: amount > 0 ? 'salary' : 'contas',
  label: id,
  status: 'scheduled',
  ...extra,
});

// Cenário fictício: salário dia 15 e 30, faturas no dia 15. Saldo de hoje: 5.000.
const TODAY = '2026-12-10';
const base: CashEvent[] = [
  ev('saldo', '2026-10-01', 6800, { status: 'done', category: 'outros' }),
  ev('mercado-nov', '2026-11-20', -1200, { status: 'done', category: 'mercado' }),
  ev('lazer-nov', '2026-11-25', -600, { status: 'done', category: 'lazer' }),
  ev('fatura-dez', '2026-12-15', -3000, { status: 'projected', type: 'invoice_payment' }),
  ev('adiantamento', '2026-12-15', 2000),
  ev('luz', '2026-12-20', -230),
  ev('salario', '2026-12-30', 2500),
  ev('adiantamento-jan', '2027-01-15', 2000),
  // 30/01/2027 é sábado: o salário cai na sexta.
  ev('salario-jan', '2027-01-29', 2500),
];

describe('paydayDates', () => {
  it('dias 15 e 30, puxando o ponto para depois de um salário adiantado ou atrasado', () => {
    expect(paydayDates(base, TODAY, 4)).toEqual(['2026-12-15', '2026-12-30', '2027-01-15', '2027-01-30']);
    const late = [...base, ev('adiantamento-fev', '2027-02-16', 2000)];
    expect(paydayDates(late, TODAY, 6).slice(4)).toEqual(['2027-02-16', '2027-02-28']);
  });

  it('em dia de pagamento, hoje é o primeiro ponto', () => {
    expect(paydayDates(base, '2026-12-15', 2)).toEqual(['2026-12-15', '2026-12-30']);
  });
});

describe('cycleStart', () => {
  it('abre no último dia de pagamento que já passou', () => {
    expect(cycleStart('2026-12-10', '2026-12-15')).toBe('2026-11-30');
    expect(cycleStart('2026-12-20', '2026-12-30')).toBe('2026-12-15');
    expect(cycleStart('2027-03-01', '2027-03-15')).toBe('2027-02-28');
  });

  it('no dia 31 o ciclo começou no dia 30, não no dia 15', () => {
    expect(cycleStart('2026-12-31', '2027-01-15')).toBe('2026-12-30');
  });

  it('em dia de pagamento, ou com o salário atrasado, ainda é o ciclo anterior', () => {
    expect(cycleStart('2026-12-15', '2026-12-15')).toBe('2026-11-30');
    expect(cycleStart('2026-12-16', '2026-12-17')).toBe('2026-11-30');
  });
});

describe('dailySpending', () => {
  it('ritmo: média do gasto realizado nos últimos 60 dias, descontando o que já está agendado', () => {
    const events = [...base, ev('feira', '2026-12-12', -100, { category: 'mercado' })];
    const r = dailySpending({ events, transactions: events, debts: [], months: [], today: TODAY, end: '2026-12-15' });
    expect(r.mode).toBe('pace');
    expect(r.daily).toBe(30);
    expect(r.perDay.get('2026-12-11')).toBe(30);
    expect(r.perDay.get('2026-12-12')).toBe(0);
  });

  it('sem histórico suficiente não inventa número', () => {
    const recent = base.filter((e) => e.date >= '2026-12-01');
    const r = dailySpending({
      events: recent,
      transactions: recent,
      debts: [],
      months: [],
      today: TODAY,
      end: '2026-12-15',
    });
    expect(r.mode).toBe('none');
    expect(r.daily).toBeNull();
  });

  it('orçamento: o que resta do teto do mês dividido pelos dias que faltam', () => {
    // Como o backend manda: teto e gasto por mês (janeiro herda o teto de dezembro).
    const months = [
      { month: '2026-12', ceiling: 2430, spent: 230, share: 1, forecast: 2200, borrowed: false },
      { month: '2027-01', ceiling: 2430, spent: 0, share: 2 / 31, forecast: 156.77, borrowed: true },
    ];
    const r = dailySpending({ events: base, transactions: base, debts: [], months, today: TODAY, end: '2027-01-02' });
    // Teto 2.430 − luz agendada 230 = 2.200 em 22 dias (10 a 31/12).
    expect(r.mode).toBe('budget');
    expect(r.daily).toBe(100);
    expect(r.perDay.get('2027-01-02')).toBeCloseTo(2430 / 31);
  });
});

describe('paydayOutlook', () => {
  it('saldo, saúde e andamento em cada dia de pagamento', () => {
    const out = paydayOutlook({
      balance: 5000,
      events: base,
      transactions: base,
      debts: [],
      months: [],
      today: TODAY,
      count: 2,
    });
    expect(out.spending).toEqual({ mode: 'pace', daily: 30, window: 60 });
    const [dec15, dec30] = out.checkpoints;

    // 15/12: entra 2.000, sai a fatura de 3.000 e 6 dias de dia a dia (180).
    expect(dec15.incomeTotal).toBe(2000);
    expect(dec15.invoiceTotal).toBe(3000);
    expect(dec15.spending).toBe(180);
    expect(dec15.balanceWithoutSpending).toBe(4000);
    expect(dec15.balance).toBe(3820);
    expect(dec15.change).toBe(-1180);

    // 30/12: luz 230, salário 2.500 e 14 dias de dia a dia (no dia da luz, o
    // agendado já cobre o ritmo).
    expect(dec30.billTotal).toBe(230);
    expect(dec30.spending).toBe(420);
    expect(dec30.balance).toBe(3820 - 230 + 2500 - 420);
    // Pior momento: a véspera do salário (13 dias de dia a dia desde o dia 15).
    expect(dec30.low).toEqual({ date: '2026-12-29', balance: 3820 - 230 - 390 });
    expect(dec30.tone).toBe('ok');
  });

  it('ciclo que fica negativo antes do salário é marcado como falta', () => {
    const events = base.map((e) => (e.id === 'luz' ? { ...e, amount: -5000 } : e));
    const out = paydayOutlook({
      balance: 5000,
      events,
      transactions: events,
      debts: [],
      months: [],
      today: TODAY,
      count: 2,
    });
    expect(out.checkpoints[1].tone).toBe('short');
    expect(out.checkpoints[1].low!.balance).toBeLessThan(0);
  });

  it('atrasados: a conta sai do saldo hoje e a entrada só entra no primeiro dia de pagamento', () => {
    const events = [...base, ev('internet', '2026-12-05', -100), ev('freela', '2026-12-01', 400)];
    const run = (list: CashEvent[], overdueIncomes: { id: string; date: string; label: string; amount: number }[]) =>
      paydayOutlook({
        balance: 5000,
        events: list,
        transactions: base,
        debts: [],
        months: [],
        overdueIncomes,
        today: TODAY,
        count: 2,
      });
    const before = run(base, []);
    const out = run(events, [{ id: 'freela', date: '2026-12-01', label: 'freela', amount: 400 }]);

    expect(out.series[0].balance).toBe(before.series[0].balance - 100);
    expect(out.series[4].balance).toBe(before.series[4].balance - 100);
    const [dec15] = out.checkpoints;
    expect(dec15.bills).toMatchObject([{ id: 'internet', late: true }]);
    expect(dec15.incomes[0]).toMatchObject({ id: 'freela', late: true });
    expect(dec15.incomeTotal).toBe(2400);
    expect(dec15.balance).toBe(before.checkpoints[0].balance! - 100 + 400);
  });

  it('as linhas de cada ciclo fecham com a variação do saldo', () => {
    const out = paydayOutlook({
      balance: 5000,
      events: [...base, ev('internet', '2026-12-05', -100)],
      transactions: base,
      debts: [],
      months: [],
      today: TODAY,
      count: 4,
    });
    for (const p of out.checkpoints) {
      expect(p.change).toBeCloseTo(p.incomeTotal - p.invoiceTotal - p.billTotal - p.spending, 1);
    }
  });

  it('sem saldo conhecido, mostra o que entra e sai mas não inventa saldo', () => {
    const out = paydayOutlook({
      balance: null,
      events: base,
      transactions: base,
      debts: [],
      months: [],
      today: TODAY,
      count: 1,
    });
    expect(out.series).toEqual([]);
    expect(out.checkpoints[0]).toMatchObject({ balance: null, low: null, change: null, invoiceTotal: 3000 });
  });
});
