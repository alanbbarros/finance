import { describe, expect, it } from 'vitest';
import { CashEvent, buildCashTimeline, monthRange, previousRange, rollingRange } from './cash-timeline';
import { CreditCard, Debt } from './finance.data';
import {
  cardLanes,
  cardPurchases,
  commitments,
  invoiceCycle,
  spendingItems,
  spendingSeries,
  upcomingPayments,
} from './timeline-lenses';

function event(date: string, amount: number, fields: Partial<CashEvent> = {}): CashEvent {
  return {
    id: fields.id ?? `${date}:${amount}`,
    date,
    day: Number(date.slice(8)),
    amount,
    category: 'mercado',
    label: 'Lançamento',
    status: 'done',
    ...fields,
  };
}

const nubank: CreditCard = {
  id: 'nu',
  name: 'Nubank',
  color: '#8A05BE',
  last4: '0001',
  closeDay: 8,
  invoiceDue: 15,
  bill: 0,
  paid: true,
  nextBill: 0,
  installments: [],
};

const today = '2026-11-30';

describe('timeline ranges', () => {
  it('builds a rolling window that crosses months, keeping the day of month apart from the position', () => {
    const range = rollingRange(today, 30);
    expect(range).toEqual({ start: '2026-11-30', end: '2026-12-30' });
    const { days } = buildCashTimeline([event('2026-12-15', -600, { status: 'scheduled' })], range, today, {
      date: today,
      amount: 1000,
    });
    expect(days).toHaveLength(31);
    expect(days[0]).toMatchObject({ day: 1, dom: 30, isToday: true, balance: 1000 });
    expect(days[15]).toMatchObject({ day: 16, dom: 15, date: '2026-12-15', balance: 400 });
  });

  it('steps back a whole month for month ranges and the same length for rolling ones', () => {
    expect(previousRange(monthRange('2026-03'))).toEqual(monthRange('2026-02'));
    expect(previousRange({ start: '2026-11-30', end: '2026-12-09' })).toEqual({
      start: '2026-11-20',
      end: '2026-11-29',
    });
  });
});

describe('invoiceCycle', () => {
  it('puts purchases up to the closing day in that invoice and later ones in the next', () => {
    expect(invoiceCycle(nubank, '2026-12-08')).toEqual({ closeDate: '2026-12-08', dueDate: '2026-12-15' });
    expect(invoiceCycle(nubank, '2026-12-09')).toEqual({ closeDate: '2027-01-08', dueDate: '2027-01-15' });
  });

  it('moves the due date to the following month when it comes before the closing day', () => {
    const card = { closeDay: 28, invoiceDue: 5 };
    expect(invoiceCycle(card, '2026-11-30')).toEqual({ closeDate: '2026-12-28', dueDate: '2027-01-05' });
  });
});

describe('cardPurchases', () => {
  it('keeps only card outflows in range, tagged with their invoice', () => {
    const range = monthRange('2026-12');
    const purchases = cardPurchases(
      [
        event('2026-12-03', -120, { cardId: 'nu', label: 'Mercado' }),
        event('2026-12-10', -45, { cardId: 'nu', status: 'scheduled' }),
        event('2026-12-11', 30, { cardId: 'nu' }),
        event('2026-12-12', -80),
        event('2027-01-02', -10, { cardId: 'nu' }),
      ],
      [nubank],
      range,
    );
    expect(purchases.map((p) => [p.date, p.amount, p.dueDate, p.pending, p.index])).toEqual([
      ['2026-12-03', 120, '2026-12-15', false, 3],
      ['2026-12-10', 45, '2027-01-15', true, 10],
    ]);
  });
});

describe('spending', () => {
  it('counts account and card consumption but leaves transfers, father purchases and placeholders out', () => {
    const range = monthRange('2026-12');
    const items = spendingItems(
      [
        event('2026-12-02', -50, { id: 'cash' }),
        event('2026-12-02', -30, { id: 'card', cardId: 'nu', category: 'lazer' }),
        event('2026-12-03', -900, { id: 'pay', type: 'invoice_payment' }),
        event('2026-12-03', -200, { id: 'dad', cardId: 'nu', thirdParty: true }),
        event('2026-12-08', -6000, { id: 'opening', cardId: 'nu', status: 'projected' }),
        event('2026-12-10', -80, { id: 'rent', recurringId: 'r1', status: 'scheduled', category: 'moradia' }),
        event('2026-12-04', 3000, { id: 'salary' }),
        event('2026-12-15', -600, { id: 'virtual:invoice:nu:2026-12-08', status: 'scheduled' }),
      ],
      [],
      range,
    );
    expect(items.map((item) => [item.id, item.via, item.pending, item.fixed])).toEqual([
      ['cash', 'conta', false, false],
      ['card', 'cartao', false, false],
      ['rent', 'conta', true, true],
    ]);

    const series = spendingSeries(items, range, '2026-12-05');
    expect(series).toMatchObject({ total: 160, realized: 80, pending: 80, dailyAverage: 16 });
    expect(series.days[1]).toMatchObject({ total: 80, cumulative: 80 });
    expect(series.days[9]).toMatchObject({ total: 80, pending: 80, cumulative: 160 });
    expect(series.peak?.date).toBe('2026-12-02');
    expect(series.categories).toEqual([
      { category: 'moradia', amount: 80 },
      { category: 'mercado', amount: 50 },
      { category: 'lazer', amount: 30 },
    ]);
  });
});

describe('commitments and upcoming payments', () => {
  const debt: Debt = {
    id: 'd1',
    label: 'Empréstimo',
    creditor: 'Banco',
    originalAmount: 1000,
    totalAmount: 1200,
    paidAmount: 0,
    remainingAmount: 1200,
    projectedTotalAmount: 1200,
    savedAmount: 0,
    totalInstallments: 12,
    paidInstallments: 0,
    monthlyAmount: 100,
    nextDueDate: '2026-12-20',
    category: 'divida',
    priority: false,
    payrollDeducted: false,
    settlement: false,
    installments: [{ id: 'i1', sequenceNo: 1, dueDate: '2026-12-20', plannedAmount: 100, status: 'pending' }],
  };
  const events = [
    event('2026-11-25', -70, { id: 'late-bill', status: 'scheduled', label: 'Luz' }),
    event('2026-12-15', -600, {
      id: 'virtual:invoice:nu:2026-12-08',
      status: 'scheduled',
      label: 'Fatura Nubank',
      cardName: 'Nubank',
    }),
    event('2026-12-15', 4000, { id: 'salary', status: 'scheduled', recurringId: 'sal', label: 'Salário' }),
    event('2026-12-15', -150, { id: 'internet', status: 'scheduled', recurringId: 'net', label: 'Internet (3/12)' }),
    event('2026-12-02', -20, { id: 'coffee' }),
    event('2026-12-05', -40, { id: 'netflix', cardId: 'nu', recurringId: 'nf', status: 'scheduled' }),
  ];

  it('lists dated obligations and incomes with their situation, skipping card subscriptions and one-off purchases', () => {
    const list = commitments(events, [debt], monthRange('2026-12'), today);
    expect(list.map((item) => [item.id, item.kind, item.status, item.groupLabel])).toEqual([
      ['virtual:invoice:nu:2026-12-08', 'invoice', 'pending', 'Fatura Nubank'],
      ['internet', 'fixed', 'pending', 'Internet'],
      ['salary', 'income', 'pending', 'Salário'],
      ['debt:i1', 'debt', 'pending', 'Empréstimo'],
    ]);
  });

  it('puts instalments paid in advance on the day they were paid, once', () => {
    const advanced: Debt = {
      ...debt,
      installments: [
        {
          ...debt.installments[0],
          id: 'i11',
          dueDate: '2027-10-20',
          status: 'advanced',
          paidAt: '2026-12-03',
          paidAmount: 180,
        },
        {
          ...debt.installments[0],
          id: 'i12',
          dueDate: '2027-11-20',
          status: 'advanced',
          paidAt: '2026-12-03',
          paidAmount: 0,
        },
      ],
    };

    const december = commitments([], [advanced], monthRange('2026-12'), today);
    expect(december.map((item) => [item.id, item.date, item.amount, item.status])).toEqual([
      ['debt:i11', '2026-12-03', -180, 'paid'],
    ]);
    expect(commitments([], [advanced], monthRange('2027-10'), today)).toEqual([]);
  });

  it('keeps a paid invoice in the same row as the upcoming ones', () => {
    const paid = event('2026-12-01', -600, {
      id: 'payment',
      type: 'invoice_payment',
      status: 'done',
      label: 'Pagamento fatura Nubank',
    });

    const list = commitments([paid, events[1]], [], monthRange('2026-12'), today);
    expect(new Set(list.map((item) => item.groupLabel))).toEqual(new Set(['Fatura Nubank']));
  });

  it('groups payments by due date, overdue first, across months', () => {
    const groups = upcomingPayments(events, [debt], today);
    expect(groups.map((group) => [group.key, group.daysAway, group.total, group.items.length])).toEqual([
      ['late', -5, -70, 1],
      ['2026-12-15', 15, -750, 2],
      ['2026-12-20', 20, -100, 1],
    ]);
    expect(groups[1].items[0].id).toBe('virtual:invoice:nu:2026-12-08');
  });
});

describe('cardLanes', () => {
  it('shows closings, dues and the invoice growing until it closes', () => {
    const range = monthRange('2026-12');
    const [lane] = cardLanes(
      [nubank],
      [
        event('2026-11-20', -100, { cardId: 'nu' }),
        event('2026-12-05', -50, { cardId: 'nu' }),
        event('2026-12-12', -30, { cardId: 'nu' }),
      ],
      range,
      today,
    );
    expect(lane.closes).toEqual([{ date: '2026-12-08', index: 8, dueDate: '2026-12-15' }]);
    expect(lane.dues).toEqual([
      { date: '2026-12-15', index: 15, closeDate: '2026-12-08', amount: 150, status: 'open' },
    ]);
    expect(lane.invoice[0]).toBe(100);
    expect(lane.invoice[7]).toBe(150);
    expect(lane.invoice[8]).toBe(0);
    expect(lane.invoice[11]).toBe(30);
    expect(lane.bestDays).toEqual([9]);
  });
});
