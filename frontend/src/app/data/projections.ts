import { CreditCard, Transaction } from './finance.data';
import { dueDateForClose, installmentCentsByClose, invoiceCycle } from './timeline-lenses';

/** Vencimento de uma fatura em aberto, calculada a partir das compras registradas. */
export interface ProjectedTransaction extends Transaction {
  id: string;
  date: string;
  virtual: true;
}

/**
 * Para cada cartao, projeta o pagamento da fatura fechada (se ainda nao paga)
 * e da fatura em acumulacao, cada uma no seu vencimento. Pagamentos reais ja
 * registrados zeram a projecao via flag `paid` / valor da fatura.
 *
 * Projeta tambem as faturas seguintes: as parcelas que caem em cada ciclo e,
 * com `transactions`, as compras ja lancadas para eles.
 */
export function projectedInvoiceTransactions(
  cards: CreditCard[],
  todayIso: string,
  transactions: readonly Transaction[] = [],
): ProjectedTransaction[] {
  const today = parseISODate(todayIso);
  const out: ProjectedTransaction[] = [];

  for (const card of cards) {
    let close = dateInMonth(today.getFullYear(), today.getMonth(), card.closeDay);
    if (close > today) close = dateInMonth(today.getFullYear(), today.getMonth() - 1, card.closeDay);

    if (card.unpaidInvoices) {
      for (const invoice of card.unpaidInvoices) {
        out.push(invoiceTx(card, parseISODate(invoice.dueDate), invoice.total, invoice.closeDate));
      }
    } else if (!card.paid && card.bill > 0) {
      out.push(invoiceTx(card, dueDateFor(close, card.closeDay, card.invoiceDue), card.bill));
    }

    const nextClose = dateInMonth(close.getFullYear(), close.getMonth() + 1, card.closeDay);
    if (card.openInvoice && card.openInvoice.total > 0) {
      const invoice = card.openInvoice;
      out.push(invoiceTx(card, parseISODate(invoice.dueDate), invoice.total, invoice.closeDate));
    } else if (card.nextBill > 0) {
      out.push(invoiceTx(card, dueDateFor(nextClose, card.closeDay, card.invoiceDue), card.nextBill));
    }

    // Later cycles: whatever is already on the card for them (recorded purchases and installments).
    const openClose = card.openInvoice?.closeDate ?? toISODate(nextClose);
    const paid = new Set(card.paidCloseDates ?? []);
    const later = new Map<string, { dueDate: string; cents: number }>();
    for (const tx of transactions) {
      if (tx.cardId !== card.id || tx.amount >= 0 || !tx.date) continue;
      const cycle = invoiceCycle(card, tx.date);
      if (cycle.closeDate <= openClose || paid.has(cycle.closeDate)) continue;
      const entry = later.get(cycle.closeDate) ?? { dueDate: cycle.dueDate, cents: 0 };
      entry.cents += Math.round(-tx.amount * 100);
      later.set(cycle.closeDate, entry);
    }
    for (const [closeDate, cents] of installmentCentsByClose(card)) {
      if (closeDate <= openClose || paid.has(closeDate)) continue;
      const entry = later.get(closeDate) ?? { dueDate: dueDateForClose(card, closeDate), cents: 0 };
      entry.cents += cents;
      later.set(closeDate, entry);
    }
    for (const [closeDate, { dueDate, cents }] of later) {
      if (cents > 0) out.push(invoiceTx(card, parseISODate(dueDate), cents / 100, closeDate));
    }
  }
  return out;
}

function invoiceTx(card: CreditCard, due: Date, amount: number, closeDate = toISODate(due)): ProjectedTransaction {
  const date = toISODate(due);
  return {
    id: `virtual:invoice:${card.id}:${closeDate}`,
    date,
    day: due.getDate(),
    amount: -amount,
    category: 'cartao',
    label: `Fatura ${card.name}`,
    status: 'scheduled',
    cardId: null,
    cardName: card.name,
    cardColor: card.color,
    virtual: true,
  };
}

function parseISODate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function toISODate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function lastDayOf(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

function dateInMonth(year: number, monthIndex: number, day: number): Date {
  const base = new Date(year, monthIndex, 1);
  return new Date(base.getFullYear(), base.getMonth(), Math.min(day, lastDayOf(base.getFullYear(), base.getMonth())));
}

function dueDateFor(close: Date, closeDay: number, invoiceDue: number): Date {
  const dueMonth = invoiceDue <= closeDay ? close.getMonth() + 1 : close.getMonth();
  return dateInMonth(close.getFullYear(), dueMonth, invoiceDue);
}
