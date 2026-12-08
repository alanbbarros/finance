import { describe, expect, it } from 'vitest';
import { CashEvent, buildCashTimeline, buildDayFlow, monthFlowTotals } from './cash-timeline';

function event(date: string, amount: number, fields: Partial<CashEvent> = {}): CashEvent {
  return {
    id: date + ':' + amount,
    date,
    day: Number(date.slice(8)),
    amount,
    category: 'contas',
    label: 'Lançamento',
    status: 'done',
    ...fields,
  };
}

describe('buildCashTimeline', () => {
  const today = '2026-11-30';

  it('uses the consolidated opening balance and includes cash movements on the reference date', () => {
    const { openingBalance, days } = buildCashTimeline(
      [
        event('2026-10-28', 750),
        event('2026-11-09', -80),
        event('2026-11-10', 100),
        event('2026-11-10', -40, { type: 'balance_adjustment' }),
        event('2026-11-11', -20.13),
      ],
      '2026-11',
      today,
      { date: '2026-11-10', amount: -190.55 },
    );

    expect(openingBalance).toBeNull();
    expect(days[8]).toMatchObject({ balance: null, realizedDelta: -80 });
    expect(days[9]).toMatchObject({
      openingBalance: -190.55,
      balance: -130.55,
      isReference: true,
      realizedDelta: 100,
      adjustment: -40,
    });
    expect(days[9].events.map((event) => event.amount)).toEqual([100]);
    expect(days[10].balance).toBe(-150.68);
  });

  it('preserves overdue events without subtracting them from realized balances', () => {
    const { days } = buildCashTimeline(
      [
        event('2026-11-10', 1500),
        event('2026-11-14', -400, { status: 'scheduled' }),
        event('2026-11-30', -250, { status: 'scheduled' }),
      ],
      '2026-11',
      today,
      null,
    );

    expect(days[13].events).toHaveLength(1);
    expect(days[13]).toMatchObject({ balance: 1500, realizedDelta: 0 });
    expect(days[29]).toMatchObject({ balance: 1500, balanceWithScheduled: 1250 });
  });

  it('carries scheduled and explicitly projected cash events across months and excludes card purchases', () => {
    const { openingBalance, days } = buildCashTimeline(
      [
        event('2026-11-30', -10),
        event('2026-11-30', -250, { status: 'scheduled' }),
        event('2026-12-04', 1900, { status: 'scheduled' }),
        event('2026-12-05', -300, { cardId: 'card-1' }),
        event('2026-12-15', -600, { id: 'virtual:invoice:card-1:2026-12-05', status: 'scheduled' }),
        event('2026-12-15', 150, { status: 'projected' }),
      ],
      '2026-12',
      today,
      { date: today, amount: 800.5 },
    );

    expect(openingBalance).toBe(540.5);
    expect(days[3]).toMatchObject({ balance: 2440.5, isPlanned: true });
    expect(days[4].events).toEqual([]);
    expect(days[14].events).toHaveLength(2);
    expect(days[14].balance).toBe(1990.5);
  });

  it('includes recorded invoice payments and confirmed settlements on their actual dates', () => {
    const { days } = buildCashTimeline(
      [event('2026-11-12', -600, { type: 'invoice_payment' }), event('2026-11-15', -90, { type: 'settlement' })],
      '2026-11',
      today,
      { date: '2026-11-01', amount: 1200 },
    );

    expect(days[11].balance).toBe(600);
    expect(days[14].balance).toBe(510);
  });
});

describe('buildDayFlow', () => {
  const today = '2026-11-20';

  it('bridges a regular day from the previous balance through incomes first, then outflows', () => {
    const { days } = buildCashTimeline(
      [
        event('2026-11-05', -40, { id: 'small' }),
        event('2026-11-05', 1000, { id: 'salary' }),
        event('2026-11-05', -300, { id: 'rent', type: 'invoice_payment' }),
      ],
      '2026-11',
      today,
      { date: '2026-11-01', amount: 500 },
    );

    const flow = buildDayFlow(days[4], today, { date: '2026-11-01', amount: 500 });
    expect(flow.start).toBe(500);
    expect(flow.end).toBe(1160);
    expect(flow.steps.map((step) => [step.id, step.kind, step.before, step.after])).toEqual([
      ['salary', 'income', 500, 1500],
      ['rent', 'invoice', 1500, 1200],
      ['small', 'expense', 1200, 1160],
    ]);
    expect(flow).toMatchObject({ income: 1000, expense: -340, outside: [] });
  });

  it('shows a same-day debit below the supplied opening balance and keeps scheduled outflows projected', () => {
    const reference = { date: today, amount: 9010 };
    const { days, openingBalance } = buildCashTimeline(
      [
        event('2026-11-20', -10, { id: 'debit' }),
        event('2026-11-20', -50, { id: 'credit', cardId: 'card-1' }),
        event('2026-11-20', -100, { id: 'later', status: 'scheduled' }),
      ],
      { start: today, end: '2026-11-21' },
      today,
      reference,
    );

    const flow = buildDayFlow(days[0], today, reference);
    expect(openingBalance).toBe(9010);
    expect(days[0].balance).toBe(9000);
    expect(flow.start).toBe(9010);
    expect(flow.steps.map((step) => [step.id, step.amount, step.pending])).toEqual([
      ['later', -100, true],
      ['debit', -10, false],
    ]);
    expect(flow.end).toBe(8900);
    expect(flow.pendingExpense).toBe(-100);
  });

  it('keeps overdue and pre-base movements out of the balance bridge', () => {
    const reference = { date: '2026-11-10', amount: 300 };
    const { days } = buildCashTimeline(
      [event('2026-11-03', -50, { id: 'old' }), event('2026-11-12', -80, { id: 'late', status: 'scheduled' })],
      '2026-11',
      today,
      reference,
    );

    const before = buildDayFlow(days[2], today, reference);
    expect(before).toMatchObject({ start: null, end: null, steps: [] });
    expect(before.outside.map((item) => item.reason)).toEqual(['before-base']);

    const overdue = buildDayFlow(days[11], today, reference);
    expect(overdue).toMatchObject({ start: 300, end: 300, steps: [] });
    expect(overdue.outside.map((item) => [item.event.id, item.reason])).toEqual([['late', 'overdue']]);
  });

  it('shows balance adjustments as an explicit bridge step', () => {
    const reference = { date: '2026-11-01', amount: 100 };
    const { days } = buildCashTimeline(
      [event('2026-11-04', 25, { type: 'balance_adjustment' })],
      '2026-11',
      today,
      reference,
    );

    const flow = buildDayFlow(days[3], today, reference);
    expect(flow.steps.map((step) => [step.kind, step.before, step.after])).toEqual([['adjustment', 100, 125]]);
  });
});

describe('monthFlowTotals', () => {
  it('sums inflows and outflows, separating what is still pending', () => {
    const { days } = buildCashTimeline(
      [
        event('2026-11-02', 1000),
        event('2026-11-25', 200, { status: 'projected' }),
        event('2026-11-03', -300),
        event('2026-11-28', -50, { status: 'scheduled' }),
      ],
      '2026-11',
      '2026-11-20',
      null,
    );

    expect(monthFlowTotals(days)).toEqual({
      income: 1200,
      expense: -350,
      pendingIncome: 200,
      pendingExpense: -50,
      net: 850,
      activeDays: 4,
    });
  });
});
