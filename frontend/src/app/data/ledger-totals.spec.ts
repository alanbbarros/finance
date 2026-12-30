import { describe, expect, it } from 'vitest';
import { Transaction } from './finance.data';
import { ledgerTotals, mixesPurchasesAndInvoices } from './ledger-totals';

function tx(amount: number, over: Partial<Transaction> = {}): Transaction {
  return { day: 1, amount, category: 'outros', label: 'x', status: 'done', ...over };
}

const salary = tx(3000);
const purchase = tx(-200, { cardId: 'c1' });
const invoice = tx(-500, { type: 'invoice_payment', category: 'cartao' });

describe('ledgerTotals', () => {
  it('com compras no cartao na lista, o pagamento da fatura nao soma de novo', () => {
    const list = [salary, purchase, invoice];

    expect(mixesPurchasesAndInvoices(list)).toBe(true);
    expect(ledgerTotals(list, mixesPurchasesAndInvoices(list))).toEqual({ income: 3000, expense: -200 });
  });

  it('a parcela so existe dentro da fatura, entao continua na soma', () => {
    const withInstallments = tx(-500, { type: 'invoice_payment', invoiceInstallments: 120 });
    const onlyInstallments = tx(-80, { type: 'invoice_payment', invoiceInstallments: 80 });

    expect(ledgerTotals([salary, purchase, withInstallments, onlyInstallments], true)).toEqual({
      income: 3000,
      expense: -400,
    });
  });

  it('so com o que passou pela conta, a fatura paga e a despesa', () => {
    const list = [salary, invoice];

    expect(mixesPurchasesAndInvoices(list)).toBe(false);
    expect(ledgerTotals(list, mixesPurchasesAndInvoices(list))).toEqual({ income: 3000, expense: -500 });
  });
});
