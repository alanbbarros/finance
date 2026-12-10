import { describe, expect, it } from 'vitest';
import { CreditCard } from './finance.data';
import {
  invoiceHeadlines,
  invoiceWhen,
  recentTransactions,
  relativeDayLabel,
  unpaidInvoicesTotal,
} from './mobile-home';

const TODAY = '2026-12-10';

const card = (id: string, extra: Partial<CreditCard> = {}): CreditCard => ({
  id,
  name: `Cartão ${id}`,
  color: '#333',
  last4: '0000',
  invoiceDue: 10,
  closeDay: 3,
  bill: 0,
  paid: false,
  nextBill: 0,
  installments: [],
  ...extra,
});

describe('invoiceHeadlines', () => {
  it('destaca a fatura fechada mais antiga e guarda a aberta ao lado', () => {
    const [row] = invoiceHeadlines(
      [
        card('a', {
          unpaidInvoices: [
            { closeDate: '2026-12-03', dueDate: '2026-12-15', total: 300 },
            { closeDate: '2026-11-03', dueDate: '2026-11-15', total: 120 },
          ],
          openInvoice: { closeDate: '2027-01-03', dueDate: '2027-01-15', total: 80 },
        }),
      ],
      TODAY,
    );
    expect(row).toMatchObject({ amount: 120, state: 'late', date: '2026-11-15', daysAway: -25, openAmount: 80 });
    expect(row.unpaidCount).toBe(2);
  });

  it('sem fatura fechada pendente, mostra a aberta pelo fechamento', () => {
    const [row] = invoiceHeadlines(
      [card('b', { openInvoice: { closeDate: '2026-12-25', dueDate: '2027-01-02', total: 410.5 } })],
      TODAY,
    );
    expect(row).toMatchObject({ amount: 410.5, state: 'open', date: '2026-12-25', daysAway: 15, openAmount: null });
  });

  it('ordena vencidas, depois a pagar por data, depois abertas', () => {
    const rows = invoiceHeadlines(
      [
        card('aberta', { openInvoice: { closeDate: '2026-12-12', dueDate: '2026-12-20', total: 1 } }),
        card('a-pagar', { unpaidInvoices: [{ closeDate: '2026-12-01', dueDate: '2026-12-12', total: 1 }] }),
        card('vencida', { unpaidInvoices: [{ closeDate: '2026-11-25', dueDate: '2026-12-02', total: 1 }] }),
        card('sem-fatura'),
      ],
      TODAY,
    );
    expect(rows.map((r) => r.cardId)).toEqual(['vencida', 'a-pagar', 'aberta']);
    expect(rows[1].state).toBe('due');
  });

  it('soma todas as faturas fechadas sem pagamento', () => {
    const cards = [
      card('a', {
        unpaidInvoices: [
          { closeDate: '2026-11-03', dueDate: '2026-11-15', total: 100.1 },
          { closeDate: '2026-12-03', dueDate: '2026-12-15', total: 200.2 },
        ],
      }),
      card('b', { openInvoice: { closeDate: '2026-12-25', dueDate: '2027-01-02', total: 999 } }),
    ];
    expect(unpaidInvoicesTotal(cards)).toBe(300.3);
  });
});

describe('recentTransactions', () => {
  const txs = [
    { id: '1', date: '2026-12-08', status: 'done' },
    { id: '2', date: '2026-12-10', status: 'done' },
    { id: '3', date: '2026-12-10', status: 'done' },
    { id: '4', date: '2026-12-12', status: 'done' },
    { id: '5', date: '2026-12-09', status: 'scheduled' },
    { id: '6', date: '2026-12-09', status: 'done' },
  ];

  it('só o que já aconteceu, do mais recente ao mais antigo, último cadastrado primeiro no mesmo dia', () => {
    expect(recentTransactions(txs, TODAY).map((t) => t.id)).toEqual(['3', '2', '6', '1']);
  });

  it('respeita o limite', () => {
    expect(recentTransactions(txs, TODAY, 2).map((t) => t.id)).toEqual(['3', '2']);
  });
});

describe('rótulos', () => {
  it('dia relativo', () => {
    expect(relativeDayLabel('2026-12-10', TODAY)).toBe('Hoje');
    expect(relativeDayLabel('2026-12-09', TODAY)).toBe('Ontem');
    expect(relativeDayLabel('2026-12-08', TODAY)).toBe('ter · 08/12');
  });

  it('prazo da fatura', () => {
    expect(invoiceWhen({ state: 'late', daysAway: -2 })).toBe('venceu há 2 dias');
    expect(invoiceWhen({ state: 'late', daysAway: -1 })).toBe('venceu ontem');
    expect(invoiceWhen({ state: 'due', daysAway: 0 })).toBe('vence hoje');
    expect(invoiceWhen({ state: 'due', daysAway: 5 })).toBe('vence em 5 dias');
    expect(invoiceWhen({ state: 'open', daysAway: 1 })).toBe('fecha amanhã');
  });
});
