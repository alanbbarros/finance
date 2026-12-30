import { CreditCard, Debt, isCashTransaction } from './finance.data';
import { CashEvent, TimelineRange, addDays, daysBetween, isInvoiceDue } from './cash-timeline';
import { debtTransactionIds } from './budget-plan';

/**
 * Derivations behind each "lens" of the Visão timeline. Everything here is
 * pure: the dashboard feeds store data in and the chart/panels render the result.
 *
 *  - Caixa:        cash balance (cash-timeline.ts) + card purchases on the day they happen.
 *  - Gastos:       consumption by day (account + card), in competência.
 *  - Compromissos: dated obligations and incomes, with their situation.
 *  - Cartões:      each card's cycle — purchases, closing, due date, invoice growing.
 */
export type Lens = 'caixa' | 'gastos' | 'compromissos' | 'cartoes';

function cents(amount: number): number {
  return Math.round(amount * 100);
}

function inRange(date: string, range: TimelineRange): boolean {
  return date >= range.start && date <= range.end;
}

/** 1-based position of `date` inside `range`. */
export function indexIn(range: TimelineRange, date: string): number {
  return daysBetween(range.start, date) + 1;
}

function isoInMonth(year: number, monthIndex: number, day: number): string {
  const first = new Date(Date.UTC(year, monthIndex, 1));
  const y = first.getUTCFullYear();
  const m = first.getUTCMonth();
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
}

// ─── Card cycle ────────────────────────────────────────────────────────────

type CycleCard = Pick<CreditCard, 'closeDay' | 'invoiceDue'>;

/** Due date of the invoice that closes on `closeDate`. */
export function dueDateForClose(card: CycleCard, closeDate: string): string {
  const [y, m] = closeDate.split('-').map(Number);
  const dueMonth = card.invoiceDue <= card.closeDay ? m : m - 1;
  return isoInMonth(y, dueMonth, card.invoiceDue);
}

/** Invoice a purchase made on `date` falls into (closing day included). */
export function invoiceCycle(card: CycleCard, date: string): { closeDate: string; dueDate: string } {
  const [y, m] = date.split('-').map(Number);
  const sameMonth = isoInMonth(y, m - 1, card.closeDay);
  const closeDate = date <= sameMonth ? sameMonth : isoInMonth(y, m, card.closeDay);
  return { closeDate, dueDate: dueDateForClose(card, closeDate) };
}

/** Parcelas de compras parceladas do cartão, somadas (em centavos) por fechamento de fatura. */
export function installmentCentsByClose(
  card: Pick<CreditCard, 'closeDay' | 'invoiceDue' | 'installments'>,
): Map<string, number> {
  const out = new Map<string, number>();
  for (const { firstCloseDate, installmentCount = 0, monthly } of card.installments) {
    if (!firstCloseDate) continue;
    const [y, m] = firstCloseDate.split('-').map(Number);
    for (let n = 0; n < installmentCount; n++) {
      const closeDate = isoInMonth(y, m - 1 + n, card.closeDay);
      out.set(closeDate, (out.get(closeDate) ?? 0) + cents(monthly));
    }
  }
  return out;
}

export function invoiceId(cardId: string, closeDate: string): string {
  return `virtual:invoice:${cardId}:${closeDate}`;
}

export interface CardPurchase {
  id: string;
  date: string;
  index: number;
  /** Positive magnitude of the purchase. */
  amount: number;
  label: string;
  category: string;
  pending: boolean;
  projected: boolean;
  thirdParty: boolean;
  cardId: string;
  cardName: string;
  cardColor: string;
  closeDate: string;
  dueDate: string;
}

/** Card purchases inside `range`, each tagged with the invoice it goes into. */
export function cardPurchases(events: CashEvent[], cards: CreditCard[], range: TimelineRange): CardPurchase[] {
  const byId = new Map(cards.map((card) => [card.id, card]));
  const out: CardPurchase[] = [];
  for (const event of events) {
    if (!event.cardId || event.amount >= 0 || !inRange(event.date, range)) continue;
    const card = byId.get(event.cardId);
    if (!card) continue;
    const cycle = invoiceCycle(card, event.date);
    out.push({
      id: event.id,
      date: event.date,
      index: indexIn(range, event.date),
      amount: -event.amount,
      label: event.label,
      category: event.category,
      pending: event.status !== 'done',
      projected: event.status === 'projected',
      thirdParty: !!event.thirdParty,
      cardId: card.id,
      cardName: event.cardName ?? card.name,
      cardColor: event.cardColor ?? card.color,
      ...cycle,
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);
}

// ─── Gastos ────────────────────────────────────────────────────────────────

export interface SpendItem {
  id: string;
  date: string;
  index: number;
  label: string;
  category: string;
  amount: number;
  via: 'conta' | 'cartao';
  cardName: string | null;
  cardColor: string | null;
  pending: boolean;
  fixed: boolean;
}

/**
 * Consumption in competência: every purchase on the day it happened, from the
 * account or a card. Transfers (invoice payments, acerto, adjustments), the
 * father's purchases, loan instalments and "previsto" placeholders stay out —
 * the same rule the Orçamento uses, so both screens tell the same story.
 */
export function spendingItems(events: CashEvent[], debts: Debt[], range: TimelineRange): SpendItem[] {
  const debtTx = debtTransactionIds(debts, events);
  const out: SpendItem[] = [];
  for (const event of events) {
    if (event.amount >= 0 || !inRange(event.date, range)) continue;
    if (event.status === 'projected' || event.thirdParty || isInvoiceDue(event)) continue;
    if ((event.type ?? 'regular') !== 'regular' || debtTx.has(event.id)) continue;
    out.push({
      id: event.id,
      date: event.date,
      index: indexIn(range, event.date),
      label: event.label,
      category: event.category,
      amount: -event.amount,
      via: event.cardId ? 'cartao' : 'conta',
      cardName: event.cardName ?? null,
      cardColor: event.cardColor ?? null,
      pending: event.status !== 'done',
      fixed: !!event.recurringId,
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);
}

export interface SpendSegment {
  category: string;
  amount: number;
  pending: boolean;
}

export interface SpendDay {
  index: number;
  date: string;
  total: number;
  pending: number;
  segments: SpendSegment[];
  items: SpendItem[];
  /** Running total of the range through this day (pending included). */
  cumulative: number;
}

export interface SpendSeries {
  days: SpendDay[];
  total: number;
  realized: number;
  pending: number;
  /** Realized spending per elapsed day (null when no day of the range has passed). */
  dailyAverage: number | null;
  peak: SpendDay | null;
  categories: { category: string; amount: number }[];
}

export function spendingSeries(items: SpendItem[], range: TimelineRange, today: string): SpendSeries {
  const length = daysBetween(range.start, range.end) + 1;
  const buckets = Array.from({ length }, () => [] as SpendItem[]);
  for (const item of items) buckets[item.index - 1]?.push(item);

  let running = 0,
    realized = 0,
    pending = 0;
  const totals = new Map<string, number>();
  const days = buckets.map((dayItems, i) => {
    const grouped = new Map<string, SpendSegment>();
    let total = 0,
      dayPending = 0;
    for (const item of dayItems) {
      const key = `${item.category}|${item.pending}`;
      const segment = grouped.get(key) ?? { category: item.category, amount: 0, pending: item.pending };
      segment.amount = (cents(segment.amount) + cents(item.amount)) / 100;
      grouped.set(key, segment);
      total += cents(item.amount);
      if (item.pending) dayPending += cents(item.amount);
      totals.set(item.category, (totals.get(item.category) ?? 0) + cents(item.amount));
    }
    running += total;
    realized += total - dayPending;
    pending += dayPending;
    return {
      index: i + 1,
      date: addDays(range.start, i),
      total: total / 100,
      pending: dayPending / 100,
      segments: [...grouped.values()].sort((a, b) => Number(a.pending) - Number(b.pending) || b.amount - a.amount),
      items: dayItems,
      cumulative: running / 100,
    };
  });

  const elapsed = today < range.start ? 0 : Math.min(length, daysBetween(range.start, today) + 1);
  const peak = days.reduce<SpendDay | null>((best, day) => (day.total > (best?.total ?? 0) ? day : best), null);
  return {
    days,
    total: running / 100,
    realized: realized / 100,
    pending: pending / 100,
    dailyAverage: elapsed ? realized / 100 / elapsed : null,
    peak,
    categories: [...totals.entries()]
      .map(([category, amount]) => ({ category, amount: amount / 100 }))
      .sort((a, b) => b.amount - a.amount),
  };
}

// ─── Compromissos ──────────────────────────────────────────────────────────

export type CommitmentKind = 'income' | 'invoice' | 'fixed' | 'debt' | 'scheduled' | 'settlement';
export type CommitmentStatus = 'paid' | 'pending' | 'late' | 'projected' | 'info';
export type CommitmentVia = 'conta' | 'cartao' | 'acerto' | 'folha';

export interface Commitment {
  id: string;
  date: string;
  label: string;
  amount: number;
  kind: CommitmentKind;
  status: CommitmentStatus;
  via: CommitmentVia;
  /** Row of the agenda this item belongs to (same bill across months). */
  group: string;
  groupLabel: string;
  color: string | null;
  event: CashEvent | null;
}

const INSTALLMENT_SUFFIX = /\s*[([]?\d+\s*\/\s*\d+[)\]]?\s*$/;

function eventStatus(event: CashEvent, today: string): CommitmentStatus {
  if (event.status === 'done') return 'paid';
  if (event.date < today) return 'late';
  return event.status === 'projected' ? 'projected' : 'pending';
}

/**
 * Dated obligations and incomes: card invoices, recurring bills, scheduled
 * one-offs, loan instalments and the acerto. Card subscriptions are left to
 * the invoice they end up in, so nothing is counted twice.
 */
export function commitments(
  events: CashEvent[],
  debts: Debt[],
  range: TimelineRange | null,
  today: string,
): Commitment[] {
  const debtTx = debtTransactionIds(debts, events);
  const out: Commitment[] = [];
  const within = (date: string) => !range || inRange(date, range);

  for (const event of events) {
    if (!within(event.date) || !isCashTransaction(event) || event.type === 'balance_adjustment') continue;
    if (debtTx.has(event.id) || event.thirdParty) continue;
    const status = eventStatus(event, today);
    const base = {
      id: event.id,
      date: event.date,
      label: event.label,
      amount: event.amount,
      status,
      via: 'conta' as const,
      event,
    };

    if (isInvoiceDue(event) || event.type === 'invoice_payment') {
      const name = event.cardName ?? event.label.replace(/^Fatura\s+/i, '');
      out.push({
        ...base,
        kind: 'invoice',
        group: `invoice:${name}`,
        groupLabel: `Fatura ${name}`,
        color: event.cardColor ?? null,
      });
    } else if (event.type === 'settlement') {
      out.push({ ...base, kind: 'settlement', group: 'settlement', groupLabel: 'Acerto', color: null });
    } else if (event.amount > 0) {
      const group = event.recurringId ? `rec:${event.recurringId}` : 'income:other';
      const groupLabel = event.recurringId ? event.label.replace(INSTALLMENT_SUFFIX, '') : 'Outras entradas';
      out.push({ ...base, kind: 'income', group, groupLabel, color: null });
    } else if (event.recurringId) {
      out.push({
        ...base,
        kind: 'fixed',
        group: `rec:${event.recurringId}`,
        groupLabel: event.label.replace(INSTALLMENT_SUFFIX, ''),
        color: null,
      });
    } else if (event.status !== 'done') {
      out.push({ ...base, kind: 'scheduled', group: 'scheduled', groupLabel: 'Avulsos agendados', color: null });
    }
  }

  for (const debt of debts) {
    const via: CommitmentVia = debt.payrollDeducted
      ? 'folha'
      : debt.settlement
        ? 'acerto'
        : debt.cardId
          ? 'cartao'
          : 'conta';
    for (const inst of debt.installments) {
      if (!within(inst.dueDate)) continue;
      const paid = inst.status !== 'pending';
      const status: CommitmentStatus = paid
        ? 'paid'
        : via !== 'conta'
          ? 'info'
          : inst.dueDate < today
            ? 'late'
            : 'pending';
      out.push({
        id: `debt:${inst.id}`,
        date: inst.dueDate,
        label: `${debt.label} · ${inst.sequenceNo}/${debt.totalInstallments}`,
        amount: -(paid ? (inst.paidAmount ?? inst.plannedAmount) : inst.plannedAmount),
        kind: 'debt',
        status,
        via,
        group: `debt:${debt.id}`,
        groupLabel: debt.label,
        color: null,
        event: null,
      });
    }
  }

  return out.sort((a, b) => a.date.localeCompare(b.date) || a.amount - b.amount);
}

export interface UpcomingGroup {
  key: string;
  date: string;
  /** Days from today (negative for the overdue group). */
  daysAway: number;
  late: boolean;
  items: Commitment[];
  total: number;
}

/**
 * The next dates with money to pay out of the account, across months:
 * overdue items first (grouped), then one group per due date.
 */
export function upcomingPayments(
  events: CashEvent[],
  debts: Debt[],
  today: string,
  horizonDays = 90,
  limit = 8,
): UpcomingGroup[] {
  const horizon = addDays(today, horizonDays);
  const payable = commitments(events, debts, null, today).filter(
    (item) =>
      item.amount < 0 &&
      (item.status === 'pending' || item.status === 'late' || item.status === 'projected') &&
      item.date <= horizon,
  );

  const groups = new Map<string, UpcomingGroup>();
  for (const item of payable) {
    const late = item.status === 'late';
    const key = late ? 'late' : item.date;
    const group = groups.get(key) ?? {
      key,
      date: item.date,
      daysAway: daysBetween(today, item.date),
      late,
      items: [],
      total: 0,
    };
    group.items.push(item);
    group.total = (cents(group.total) + cents(item.amount)) / 100;
    if (late && item.date < group.date) {
      group.date = item.date;
      group.daysAway = daysBetween(today, item.date);
    }
    groups.set(key, group);
  }
  for (const group of groups.values()) group.items.sort((a, b) => a.amount - b.amount);
  return [...groups.values()]
    .sort((a, b) => Number(b.late) - Number(a.late) || a.date.localeCompare(b.date))
    .slice(0, limit);
}

// ─── Cartões ───────────────────────────────────────────────────────────────

export type InvoiceStatus = 'paid' | 'pending' | 'late' | 'open';

export interface CardDue {
  date: string;
  index: number;
  closeDate: string;
  amount: number;
  status: InvoiceStatus;
}

export interface CardLane {
  card: CreditCard;
  purchases: CardPurchase[];
  closes: { date: string; index: number; dueDate: string }[];
  dues: CardDue[];
  /** Open-invoice total at the end of each day of the range. */
  invoice: number[];
  /** First day of each new cycle in the range: purchases there take the longest to be paid. */
  bestDays: number[];
}

function closesAround(card: CycleCard, range: TimelineRange, monthsBefore: number, monthsAfter: number): string[] {
  const [y, m] = range.start.split('-').map(Number);
  const [ey, em] = range.end.split('-').map(Number);
  const span = (ey - y) * 12 + (em - m);
  const out: string[] = [];
  for (let k = -monthsBefore; k <= span + monthsAfter; k++) out.push(isoInMonth(y, m - 1 + k, card.closeDay));
  return out;
}

function invoiceStatus(card: CreditCard, closeDate: string, dueDate: string, today: string): InvoiceStatus {
  const paid =
    card.paidCloseDates?.includes(closeDate) ||
    (!!card.legacyLastPaidCloseDate && closeDate <= card.legacyLastPaidCloseDate);
  if (paid) return 'paid';
  if (closeDate >= today) return 'open';
  return dueDate < today ? 'late' : 'pending';
}

export function cardLanes(cards: CreditCard[], events: CashEvent[], range: TimelineRange, today: string): CardLane[] {
  const length = daysBetween(range.start, range.end) + 1;
  return cards.map((card) => {
    const all = events.filter((event) => event.cardId === card.id && event.amount < 0);
    const installments = installmentCentsByClose(card);
    const perClose = new Map(installments);
    for (const event of all) {
      const { closeDate } = invoiceCycle(card, event.date);
      perClose.set(closeDate, (perClose.get(closeDate) ?? 0) + cents(-event.amount));
    }
    const known = new Map<string, number>();
    for (const inv of [...(card.unpaidInvoices ?? []), ...(card.openInvoice ? [card.openInvoice] : [])]) {
      known.set(inv.closeDate, cents(inv.total));
    }

    const closeDates = closesAround(card, range, 2, 1);
    const closes = closeDates
      .filter((date) => inRange(date, range))
      .map((date) => ({ date, index: indexIn(range, date), dueDate: dueDateForClose(card, date) }));
    const dues: CardDue[] = [];
    for (const closeDate of closeDates) {
      const dueDate = dueDateForClose(card, closeDate);
      if (!inRange(dueDate, range)) continue;
      const amount = (known.get(closeDate) ?? perClose.get(closeDate) ?? 0) / 100;
      const status = invoiceStatus(card, closeDate, dueDate, today);
      // Nothing known about this invoice (e.g. before the user started recording): no marker.
      if (!amount) continue;
      dues.push({ date: dueDate, index: indexIn(range, dueDate), closeDate, amount, status });
    }

    // Running open invoice: the cycle's instalments plus its purchases up to each day.
    const invoice: number[] = [];
    const sorted = [...all].sort((a, b) => a.date.localeCompare(b.date));
    for (let i = 0; i < length; i++) {
      const date = addDays(range.start, i);
      const { closeDate } = invoiceCycle(card, date);
      let total = installments.get(closeDate) ?? 0;
      for (const event of sorted) {
        if (event.date > date) break;
        if (invoiceCycle(card, event.date).closeDate === closeDate) total += cents(-event.amount);
      }
      invoice.push(total / 100);
    }

    const bestDays = closes.map((close) => close.index + 1).filter((index) => index <= length);
    if (closeDates.includes(addDays(range.start, -1))) bestDays.unshift(1);

    return {
      card,
      purchases: cardPurchases(all, [card], range),
      closes,
      dues,
      invoice,
      bestDays,
    };
  });
}
