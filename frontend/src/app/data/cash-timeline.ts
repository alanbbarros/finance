import { Transaction, dateForDay, daysInMonth, isCashTransaction } from './finance.data';

export interface CashBalanceReference {
  date: string;
  /** Consolidated balance at the start of date, before that day's movements. */
  amount: number;
}

export interface CashEvent extends Transaction {
  id: string;
  date: string;
}

function cents(amount: number): number {
  return Math.round(amount * 100);
}

/** Inclusive span of calendar days shown by the timeline (ISO dates). */
export interface TimelineRange {
  start: string;
  end: string;
}

export function monthRange(month: string): TimelineRange {
  return { start: dateForDay(month, 1), end: dateForDay(month, daysInMonth(month)) };
}

export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}

/** Today plus the next `days` days — the rolling "próximos 30 dias" window. */
export function rollingRange(today: string, days = 30): TimelineRange {
  return { start: today, end: addDays(today, days) };
}

/** Range of the same length right before `range` (the previous month for a month range). */
export function previousRange(range: TimelineRange): TimelineRange {
  if (range.start.endsWith('-01') && range.end === monthRange(range.start.slice(0, 7)).end) {
    const [y, m] = range.start.split('-').map(Number);
    const prev = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
    return monthRange(prev);
  }
  const length = daysBetween(range.start, range.end) + 1;
  return { start: addDays(range.start, -length), end: addDays(range.start, -1) };
}

export function isInvoiceDue(event: CashEvent): boolean {
  return event.id.startsWith('virtual:invoice:');
}

/**
 * Day-by-day cash view of `period` (a month key or an explicit range).
 * `day` is the 1-based position inside the range; `dom` is the day of month.
 */
export function buildCashTimeline(
  transactions: CashEvent[],
  period: string | TimelineRange,
  today: string,
  reference: CashBalanceReference | null,
) {
  const range = typeof period === 'string' ? monthRange(period) : period;
  const events = transactions.filter(isCashTransaction);
  const monthStart = range.start;
  const monthEnd = range.end;
  const datedEvents = new Map<string, CashEvent[]>();
  let recorded = reference && reference.date < monthStart ? cents(reference.amount) : 0;
  let scheduledBeforeMonth = 0;

  for (const event of events) {
    if (event.date < monthStart && movesBalance(event, today, reference)) {
      if (event.status === 'done') recorded += cents(event.amount);
      else scheduledBeforeMonth += cents(event.amount);
    }
    if (event.date >= monthStart && event.date <= monthEnd) {
      const dayEvents = datedEvents.get(event.date) ?? [];
      dayEvents.push(event);
      datedEvents.set(event.date, dayEvents);
    }
  }

  let scheduled = scheduledBeforeMonth;

  const days = Array.from({ length: daysBetween(range.start, range.end) + 1 }, (_, index) => {
    const day = index + 1;
    const date = addDays(range.start, index);
    const dom = Number(date.slice(8, 10));
    const dayEvents = datedEvents.get(date) ?? [];
    const isReference = reference?.date === date;
    const hasBalance = !reference || date >= reference.date;
    if (isReference) recorded = cents(reference.amount);
    const openingBalance = hasBalance ? (recorded + scheduled) / 100 : null;
    let realizedDelta = 0;
    let adjustment = 0;
    for (const event of dayEvents) {
      if (event.status === 'done') {
        const amount = cents(event.amount);
        if (hasBalance) {
          recorded += amount;
          if (event.type === 'balance_adjustment') adjustment += amount;
        }
        if (event.type !== 'balance_adjustment') realizedDelta += amount;
      } else if (hasBalance && date >= today) {
        scheduled += cents(event.amount);
      }
    }
    const visibleEvents = dayEvents.filter((event) => event.type !== 'balance_adjustment');
    const isPlanned = date > today;
    return {
      day,
      dom,
      date,
      events: visibleEvents,
      isPlanned,
      isReference,
      openingBalance,
      isToday: date === today,
      realizedDelta: realizedDelta / 100,
      adjustment: adjustment / 100,
      balance: hasBalance ? (recorded + (isPlanned ? scheduled : 0)) / 100 : null,
      balanceWithScheduled: hasBalance ? (recorded + scheduled) / 100 : null,
    };
  });

  return { openingBalance: days[0]?.openingBalance ?? null, days };
}

export type CashTimeline = ReturnType<typeof buildCashTimeline>;
export type CashTimelineDay = CashTimeline['days'][number];
export type FlowKind = 'income' | 'expense' | 'invoice' | 'adjustment';

export function flowKind(event: CashEvent): FlowKind {
  if (isInvoiceDue(event) || event.type === 'invoice_payment') return 'invoice';
  return event.amount > 0 ? 'income' : 'expense';
}

/** Whether the event moves the projected end-of-day balance of the timeline. */
export function movesBalance(event: CashEvent, today: string, reference: CashBalanceReference | null): boolean {
  return (!reference || event.date >= reference.date) && (event.status === 'done' || event.date >= today);
}

export interface FlowStep {
  id: string;
  label: string;
  amount: number;
  kind: FlowKind;
  pending: boolean;
  event: CashEvent | null;
  before: number | null;
  after: number | null;
}

export interface DayFlow {
  /** Projected balance before the first movement of the day (null before the saldo-base). */
  start: number | null;
  /** Projected balance after every movement of the day, scheduled ones included. */
  end: number | null;
  /** Movements that change the balance, incomes first, then outflows (largest first). */
  steps: FlowStep[];
  /** Movements recorded on the day that are not part of the balance. */
  outside: { event: CashEvent; reason: 'overdue' | 'before-base' }[];
  income: number;
  expense: number;
  pendingIncome: number;
  pendingExpense: number;
}

const byFlowOrder = (a: { amount: number }, b: { amount: number }) =>
  (a.amount > 0 ? 0 : 1) - (b.amount > 0 ? 0 : 1) || Math.abs(b.amount) - Math.abs(a.amount);

/**
 * Bridges the balance of a single day: where it started, which movements
 * moved it (in a stable, readable order) and where it ended.
 */
export function buildDayFlow(day: CashTimelineDay, today: string, reference: CashBalanceReference | null): DayFlow {
  const start = day.openingBalance;
  const end = day.balanceWithScheduled;
  const moving: CashEvent[] = [];
  const outside: DayFlow['outside'] = [];
  let income = 0,
    expense = 0,
    pendingIncome = 0,
    pendingExpense = 0;

  for (const event of day.events) {
    const amount = cents(event.amount);
    const pending = event.status !== 'done';
    if (amount > 0) {
      income += amount;
      if (pending) pendingIncome += amount;
    } else {
      expense += amount;
      if (pending) pendingExpense += amount;
    }
    if (end !== null && movesBalance(event, today, reference)) moving.push(event);
    else outside.push({ event, reason: end === null ? 'before-base' : 'overdue' });
  }

  const ordered: Omit<FlowStep, 'before' | 'after'>[] = [...moving].sort(byFlowOrder).map((event) => ({
    id: event.id,
    label: event.label,
    amount: event.amount,
    kind: flowKind(event),
    pending: event.status !== 'done',
    event,
  }));
  if (day.adjustment) {
    ordered.push({
      id: `adjustment:${day.date}`,
      label: 'Ajuste de saldo',
      amount: day.adjustment,
      kind: 'adjustment',
      pending: false,
      event: null,
    });
  }

  let running = start === null ? null : cents(start);
  const steps = ordered.map((step) => {
    const before = running === null ? null : running / 100;
    if (running !== null) running += cents(step.amount);
    return { ...step, before, after: running === null ? null : running / 100 };
  });
  outside.sort((a, b) => byFlowOrder(a.event, b.event));

  return {
    start,
    end,
    steps,
    outside,
    income: income / 100,
    expense: expense / 100,
    pendingIncome: pendingIncome / 100,
    pendingExpense: pendingExpense / 100,
  };
}

export interface MonthFlowTotals {
  income: number;
  expense: number;
  pendingIncome: number;
  pendingExpense: number;
  net: number;
  activeDays: number;
}

export function monthFlowTotals(days: CashTimelineDay[]): MonthFlowTotals {
  let income = 0,
    expense = 0,
    pendingIncome = 0,
    pendingExpense = 0,
    activeDays = 0;
  for (const day of days) {
    if (day.events.length) activeDays += 1;
    for (const event of day.events) {
      const amount = cents(event.amount);
      const pending = event.status !== 'done';
      if (amount > 0) {
        income += amount;
        if (pending) pendingIncome += amount;
      } else {
        expense += amount;
        if (pending) pendingExpense += amount;
      }
    }
  }
  return {
    income: income / 100,
    expense: expense / 100,
    pendingIncome: pendingIncome / 100,
    pendingExpense: pendingExpense / 100,
    net: (income + expense) / 100,
    activeDays,
  };
}
