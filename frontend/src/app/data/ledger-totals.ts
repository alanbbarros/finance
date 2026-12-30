import { Transaction } from './finance.data';

/**
 * Totais da lista de lancamentos. A compra no cartao aparece no dia em que foi
 * feita e, no mes seguinte, de novo dentro do pagamento da fatura: numa lista
 * que mostra compras no cartao, somar os dois contaria o mesmo gasto duas vezes.
 * A parcela e a excecao: nao tem lancamento proprio, entao conta pela fatura.
 */
export function mixesPurchasesAndInvoices(transactions: Transaction[]): boolean {
  return transactions.some((t) => t.cardId) && transactions.some((t) => t.type === 'invoice_payment');
}

export function ledgerTotals(transactions: Transaction[], onlyInvoiceInstallments: boolean) {
  let income = 0,
    expense = 0;
  for (const t of transactions) {
    if (onlyInvoiceInstallments && t.type === 'invoice_payment') {
      expense -= t.invoiceInstallments ?? 0;
      continue;
    }
    if (t.amount > 0) income += t.amount;
    else expense += t.amount;
  }
  return { income, expense };
}
