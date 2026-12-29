import { Transaction } from './finance.data';

/**
 * Totais da lista de lancamentos. A compra no cartao aparece no dia em que foi
 * feita e, no mes seguinte, de novo dentro do pagamento da fatura: numa lista
 * que mostra compras no cartao, somar os dois contaria o mesmo gasto duas vezes.
 */
export function mixesPurchasesAndInvoices(transactions: Transaction[]): boolean {
  return transactions.some((t) => t.cardId) && transactions.some((t) => t.type === 'invoice_payment');
}

export function ledgerTotals(transactions: Transaction[], skipInvoicePayments: boolean) {
  let income = 0,
    expense = 0;
  for (const t of transactions) {
    if (skipInvoicePayments && t.type === 'invoice_payment') continue;
    if (t.amount > 0) income += t.amount;
    else expense += t.amount;
  }
  return { income, expense };
}
