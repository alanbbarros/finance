import { describe, expect, it } from 'vitest';
import { CashEvent } from './cash-timeline';
import { upcomingPayments } from './timeline-lenses';
import { ceilingFor, freeUntilNextIncome, projectHorizon, spendingForecast } from './horizon';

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

// Cenário fictício de dez/2026: faturas no dia 15, salário no 15 e no 30.
const TODAY = '2026-12-01';
const events: CashEvent[] = [
  ev('fatura-dez', '2026-12-15', -6200, { status: 'projected', type: 'invoice_payment' }),
  ev('adiantamento', '2026-12-15', 2000),
  ev('salario', '2026-12-30', 2500),
  ev('fatura-jan', '2027-01-15', -2100, { status: 'projected', type: 'invoice_payment' }),
  ev('adiantamento-jan', '2027-01-15', 2400),
  ev('salario-jan', '2027-01-29', 2600),
  ev('compra-hoje', '2026-12-01', -120, { status: 'done', cardId: 'nu', category: 'mercado' }),
];
const upcoming = upcomingPayments(events, [], TODAY, 90, Infinity);

describe('freeUntilNextIncome', () => {
  it('desconta só o que vence até o próximo salário, sem contar o salário', () => {
    const r = freeUntilNextIncome(9000, events, upcoming, TODAY);
    expect(r.incomeDate).toBe('2026-12-15');
    expect(r.dueBefore).toBe(6200);
    expect(r.free).toBe(2800);
  });

  it('depois do dia 15 olha até o salário do dia 30', () => {
    const later = events.filter((e) => e.date >= '2026-12-16');
    const r = freeUntilNextIncome(4800, later, upcomingPayments(later, [], '2026-12-16', 90, Infinity), '2026-12-16');
    expect(r.incomeDate).toBe('2026-12-30');
    expect(r.dueBefore).toBe(0);
    expect(r.free).toBe(4800);
  });
});

describe('ceilingFor', () => {
  const plans = [
    { month: '2026-12', ceiling: 3000 },
    { month: '2027-02', ceiling: 2500 },
  ];
  it('usa o plano do mês ou herda o anterior', () => {
    expect(ceilingFor(plans, '2026-12')).toEqual({ ceiling: 3000, borrowed: false });
    expect(ceilingFor(plans, '2027-01')).toEqual({ ceiling: 3000, borrowed: true });
    expect(ceilingFor(plans, '2027-03')).toEqual({ ceiling: 2500, borrowed: true });
    expect(ceilingFor([], '2026-12')).toBeNull();
  });
});

describe('spendingForecast', () => {
  it('mês corrente: o que resta do teto; seguintes: proporcional aos dias da janela', () => {
    const months = spendingForecast([{ month: '2026-12', ceiling: 3100 }], events, [], TODAY, '2027-01-15')!;
    expect(months[0]).toMatchObject({ month: '2026-12', spent: 120, share: 1, forecast: 2980 });
    expect(months[1].month).toBe('2027-01');
    expect(months[1].forecast).toBeCloseTo((3100 * 15) / 31, 2);
  });

  it('sem orçamento não inventa número', () => {
    expect(spendingForecast([], events, [], TODAY, '2026-12-31')).toBeNull();
  });
});

describe('projectHorizon', () => {
  const base = { balance: 9000, events, transactions: events, debts: [], upcoming, today: TODAY };

  it('30 dias: saldo + salários − faturas − gasto previsto', () => {
    const p = projectHorizon({ ...base, plans: [{ month: '2026-12', ceiling: 3120 }], days: 30 });
    expect(p.incomes).toBe(4500);
    expect(p.payments).toBe(6200);
    expect(p.leftoverWithoutSpending).toBe(7300);
    expect(p.spending).toBe(3000);
    expect(p.leftover).toBe(4300);
  });

  it('sem orçamento: sobra fica indefinida, mas mostra a conta sem o dia a dia', () => {
    const p = projectHorizon({ ...base, plans: [], days: 60 });
    expect(p.leftover).toBeNull();
    expect(p.leftoverWithoutSpending).toBe(round(9000 + 4500 + 5000 - 6200 - 2100));
  });
});

function round(v: number) {
  return Math.round(v * 100) / 100;
}
