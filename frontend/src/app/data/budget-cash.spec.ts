import { describe, expect, it } from 'vitest';
import { budgetMonthCash } from './budget-cash';
import { CashEvent } from './cash-timeline';

function event(date: string, amount: number, fields: Partial<CashEvent> = {}): CashEvent {
  return {
    id: `${date}:${amount}`,
    date,
    day: Number(date.slice(8)),
    amount,
    category: 'contas',
    label: 'Lançamento',
    status: 'done',
    ...fields,
  };
}

describe('budgetMonthCash', () => {
  const reference = { date: '2026-11-30', amount: 1000.17 };

  it('carrega o saldo confirmado para o primeiro dia e conta a fatura sem repetir a compra', () => {
    const cash = budgetMonthCash('2026-12', '2026-12-02', reference, [
      event('2026-11-30', -825),
      event('2026-12-01', 200),
      event('2026-12-01', -130, { cardId: 'card' }),
      event('2026-12-10', -130, { status: 'scheduled' }),
      event('2026-12-20', 500, { status: 'projected' }),
      event('2026-12-01', 70, { status: 'scheduled' }),
      event('2027-01-10', -95, { status: 'scheduled' }),
    ]);

    expect(cash).toMatchObject({ openingBalance: 175.17, received: 200, expected: 500, paymentTotal: 130 });
  });

  it('inclui uma conta vencida no mês atual e a carrega uma única vez para saldos futuros', () => {
    const events = [
      event('2026-11-30', -30, { status: 'scheduled' }),
      event('2026-12-20', 400, { status: 'scheduled' }),
      event('2026-12-22', -50, { status: 'scheduled' }),
    ];

    expect(budgetMonthCash('2026-12', '2026-12-01', reference, events)).toMatchObject({
      openingBalance: 1000.17,
      paymentTotal: 80,
    });
    expect(budgetMonthCash('2027-01', '2026-12-01', reference, events)).toMatchObject({
      openingBalance: 1320.17,
      paymentTotal: 0,
    });
  });

  it('desconsidera previsões no fechamento histórico e exige uma referência para informar saldo', () => {
    const events = [
      event('2026-12-20', 500, { status: 'scheduled' }),
      event('2026-12-22', -50, { status: 'scheduled' }),
      event('2026-12-26', -100, { type: 'invoice_payment' }),
    ];

    expect(budgetMonthCash('2026-12', '2027-01-01', reference, events)).toMatchObject({
      openingBalance: 1000.17,
      expected: 0,
      paymentTotal: 100,
    });
    expect(budgetMonthCash('2026-11', '2027-01-01', reference, events).openingBalance).toBeNull();
    expect(budgetMonthCash('2026-12', '2027-01-01', null, events).openingBalance).toBeNull();
  });
});
