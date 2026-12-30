/**
 * Derivações da Visão no celular: a fatura que importa de cada cartão e as
 * últimas movimentações. Puras, para testar sem Angular.
 */
import { CardBrand, CreditCard } from './finance.data';
import { daysBetween } from './cash-timeline';

export type InvoiceState = 'late' | 'due' | 'open';

export interface InvoiceHeadline {
  cardId: string;
  name: string;
  color: string;
  last4: string;
  brand: CardBrand | null;
  /** Valor da fatura em destaque. */
  amount: number;
  /** late = fechada e vencida; due = fechada, a pagar; open = ciclo atual acumulando. */
  state: InvoiceState;
  /** Vencimento (late/due) ou fechamento (open). */
  date: string;
  /** Dias de hoje até `date` (negativo quando vencida). */
  daysAway: number;
  /** Fatura aberta (ciclo atual) quando o destaque é uma fatura fechada a pagar. */
  openAmount: number | null;
  /** Quantas faturas fechadas ainda estão sem pagamento. */
  unpaidCount: number;
}

const STATE_ORDER: Record<InvoiceState, number> = { late: 0, due: 1, open: 2 };

/**
 * Uma fatura por cartão, a mais urgente: a fechada mais antiga sem pagamento;
 * se não houver, a aberta do ciclo atual. Ordem: vencidas, a pagar, abertas.
 */
export function invoiceHeadlines(cards: CreditCard[], today: string): InvoiceHeadline[] {
  const rows: InvoiceHeadline[] = [];
  for (const card of cards) {
    const unpaid = [...(card.unpaidInvoices ?? [])].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    const base = {
      cardId: card.id,
      name: card.name,
      color: card.color,
      last4: card.last4,
      brand: card.brand ?? null,
      unpaidCount: unpaid.length,
    };
    const first = unpaid[0];
    if (first) {
      const daysAway = daysBetween(today, first.dueDate);
      rows.push({
        ...base,
        amount: first.total,
        state: daysAway < 0 ? 'late' : 'due',
        date: first.dueDate,
        daysAway,
        openAmount: card.openInvoice?.total ?? null,
      });
    } else if (card.openInvoice) {
      rows.push({
        ...base,
        amount: card.openInvoice.total,
        state: 'open',
        date: card.openInvoice.closeDate,
        daysAway: daysBetween(today, card.openInvoice.closeDate),
        openAmount: null,
      });
    }
  }
  return rows.sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || a.date.localeCompare(b.date));
}

/** Soma das faturas fechadas que ainda não foram pagas (todas, não só a primeira). */
export function unpaidInvoicesTotal(cards: CreditCard[]): number {
  const total = cards.reduce(
    (sum, card) => sum + (card.unpaidInvoices ?? []).reduce((s, invoice) => s + invoice.total, 0),
    0,
  );
  return Math.round(total * 100) / 100;
}

interface DatedTransaction {
  date: string;
  status: string;
}

/**
 * O que já aconteceu, do mais recente para o mais antigo. No mesmo dia, o
 * último cadastrado vem primeiro (a API devolve em ordem de criação).
 */
export function recentTransactions<T extends DatedTransaction>(transactions: T[], today: string, limit = 8): T[] {
  return transactions
    .map((tx, index) => ({ tx, index }))
    .filter(({ tx }) => tx.status === 'done' && tx.date <= today)
    .sort((a, b) => b.tx.date.localeCompare(a.tx.date) || b.index - a.index)
    .slice(0, limit)
    .map(({ tx }) => tx);
}

const WEEKDAY = new Intl.DateTimeFormat('pt-BR', { weekday: 'short' });

/** "Hoje", "Ontem" ou "ter · 08/12". */
export function relativeDayLabel(date: string, today: string): string {
  const diff = daysBetween(date, today);
  if (diff === 0) return 'Hoje';
  if (diff === 1) return 'Ontem';
  const weekday = WEEKDAY.format(new Date(date + 'T12:00:00')).replace('.', '');
  return `${weekday} · ${date.slice(8, 10)}/${date.slice(5, 7)}`;
}

/** Texto curto de prazo de uma fatura em destaque. */
export function invoiceWhen(invoice: Pick<InvoiceHeadline, 'state' | 'daysAway'>): string {
  const d = invoice.daysAway;
  if (invoice.state === 'open') {
    if (d <= 0) return 'fecha hoje';
    return d === 1 ? 'fecha amanhã' : `fecha em ${d} dias`;
  }
  if (d < 0) return d === -1 ? 'venceu ontem' : `venceu há ${-d} dias`;
  if (d === 0) return 'vence hoje';
  return d === 1 ? 'vence amanhã' : `vence em ${d} dias`;
}
