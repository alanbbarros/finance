export type TransactionStatus = 'done' | 'scheduled' | 'projected';
export type CategoryKey = string;
export type ToneKey = 'positive' | 'food' | 'transport' | 'home' | 'health' | 'leisure' | 'card' | 'debt' | 'misc';

export interface Category {
  label: string;
  kind: 'income' | 'expense';
  tone: ToneKey;
}

export type TransactionType = 'regular' | 'invoice_payment' | 'settlement' | 'balance_adjustment';

export interface Transaction {
  day: number;
  date?: string;
  amount: number;
  category: CategoryKey;
  label: string;
  status: TransactionStatus;
  type?: TransactionType;
  /** Pagamento de parcela de divida: compromisso, nao gasto do dia a dia. */
  debtPayment?: boolean;
  /** Compra do pai: sai das estatisticas pessoais e abate o acerto mensal. */
  thirdParty?: boolean;
  /** Ja incluida em um acerto confirmado. */
  settled?: boolean;
  cardId?: string | null;
  cardName?: string | null;
  cardColor?: string | null;
  recurringId?: string | null;
}

/**
 * Evento de caixa: dinheiro que entra/sai da conta. Compras no cartao
 * (cardId preenchido) viram caixa apenas no pagamento da fatura.
 */
export function isCashTransaction(t: Transaction): boolean {
  return !t.cardId;
}

export interface RecurringTransaction {
  id: string;
  label: string;
  amount: number;
  category: CategoryKey;
  dayOfMonth: number;
  cardId?: string | null;
  cardName?: string | null;
  startDate: string;
  endDate?: string | null;
  currentInstallment?: number | null;
  totalInstallments?: number | null;
  active: boolean;
}

export interface CardInstallment {
  label: string;
  remaining: number;
  monthly: number;
  /** Fechamento da fatura da primeira parcela; as outras vêm nos meses seguintes. */
  firstCloseDate?: string;
  installmentCount?: number;
}

export type CardBrand = 'VISA' | 'MASTER' | 'ELO' | 'AMEX' | 'HIPER' | 'OUTRO';

export interface CreditCard {
  id: string;
  name: string;
  color: string;
  last4: string;
  brand?: CardBrand | null;
  creditLimit?: number | null;
  invoiceDue: number;
  closeDay: number;
  bill: number;
  paid: boolean;
  nextBill: number;
  installments: CardInstallment[];
  unpaidInvoices?: CardInvoiceSummary[];
  paidCloseDates?: string[];
  legacyLastPaidCloseDate?: string | null;
  canChangeCycle?: boolean;
  lastClosedDate?: string;
  openInvoice?: CardInvoiceSummary;
}

export interface CardInvoiceSummary {
  closeDate: string;
  dueDate: string;
  total: number;
}

export interface DebtInstallment {
  id: string;
  sequenceNo: number;
  dueDate: string;
  plannedAmount: number;
  paidAmount?: number | null;
  status: 'pending' | 'paid' | 'advanced';
  paidAt?: string | null;
  transactionId?: string | null;
}

export interface Debt {
  id: string;
  label: string;
  creditor: string;
  /** Valor efetivamente recebido ao contratar o emprestimo. */
  originalAmount: number;
  /** Soma originalmente contratada de todas as parcelas. */
  totalAmount: number;
  /** Total efetivamente desembolsado nas parcelas concluidas. */
  paidAmount: number;
  /** Soma planejada das parcelas ainda abertas. */
  remainingAmount: number;
  /** Pago efetivo + parcelas abertas, ja considerando descontos obtidos. */
  projectedTotalAmount: number;
  /** Diferenca entre o planejado e o pago nas antecipacoes. */
  savedAmount: number;
  totalInstallments: number;
  paidInstallments: number;
  monthlyAmount: number;
  nextDueDate: string;
  projectedPayoffDate?: string | null;
  category: CategoryKey;
  priority: boolean;
  /** Consignado: desconta em folha, da baixa automatica sem evento de caixa. */
  payrollDeducted: boolean;
  /** Do lado do pai: parcelas quitadas pelo Pix unico do acerto mensal. */
  settlement: boolean;
  cardId?: string | null;
  cardName?: string | null;
  installments: DebtInstallment[];
}

export interface BudgetCategory {
  planned: number;
  color: string;
}

export interface Budget {
  total: number;
  byCategory: Partial<Record<CategoryKey, BudgetCategory>>;
}

export interface DayTotals {
  income: number;
  expense: number;
  net: number;
  count: number;
}

export interface BalancePoint {
  day: number;
  balance: number;
  realized: boolean;
}

export interface MonthSummary {
  inFlow: number;
  outRealized: number;
  outCommitted: number;
  outProjected: number;
  spentTotal: number;
  plannedTotal: number;
  balanceNow: number;
  balanceEOM: number;
  daysElapsed: number;
  daysTotal: number;
}

export interface CalendarCell {
  d: number | null;
  tx: Transaction[];
  totals: DayTotals;
  cumBal: number | null;
  isToday: boolean;
  isPast: boolean;
  dots: CategoryKey[];
  heatIntensity: number;
  commits: Transaction[];
  hasCommit: boolean;
  isScheduled: boolean;
}

export function fmtBRL(v: number, opts: { sign?: boolean; compactZero?: boolean } = {}): string {
  const sign = opts.sign ? (v > 0 ? '+' : v < 0 ? '-' : '') : v < 0 ? '-' : '';
  const abs = Math.abs(v);
  const formatted = abs.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return opts.compactZero && abs === 0 ? 'R$ 0' : `${sign}R$ ${formatted}`;
}

export function fmtBRLshort(v: number): string {
  const abs = Math.abs(v);
  const sign = v < 0 ? '-' : '';
  if (abs >= 1000) return `${sign}R$ ${(abs / 1000).toFixed(1)}k`;
  return `${sign}R$ ${Math.round(abs)}`;
}

export function dateForDay(monthKey: string, day: number): string {
  return `${monthKey}-${String(day).padStart(2, '0')}`;
}

export function daysInMonth(monthKey: string): number {
  const [year, month] = monthKey.split('-').map(Number);
  return new Date(year, month, 0).getDate();
}

export function firstWeekday(monthKey: string): number {
  const [year, month] = monthKey.split('-').map(Number);
  return new Date(year, month - 1, 1).getDay();
}

export function filterByMonth(txList: Transaction[], monthKey: string): Transaction[] {
  return txList.filter((t) => (t.date ?? dateForDay(monthKey, t.day)).startsWith(monthKey));
}

function txDateKey(tx: Transaction, fallbackMonthKey: string): string {
  return tx.date ?? dateForDay(fallbackMonthKey, tx.day);
}

export function txByDay(day: number, txList: Transaction[] = [], monthKey?: string): Transaction[] {
  return txList.filter((t) => t.day === day && (!monthKey || txDateKey(t, monthKey).startsWith(monthKey)));
}

export function dayTotals(day: number, txList: Transaction[] = [], monthKey?: string): DayTotals {
  const tx = txByDay(day, txList, monthKey);
  const income = tx.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0);
  const expense = tx.filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0);
  return { income, expense, net: income + expense, count: tx.length };
}

export function cumulativeBalance(throughDay: number, txList: Transaction[] = [], monthKey?: string): number {
  if (!monthKey) {
    return txList.filter((t) => t.day <= throughDay).reduce((s, t) => s + t.amount, 0);
  }

  const monthStart = dateForDay(monthKey, 1);
  const cappedDay = Math.min(Math.max(throughDay, 0), daysInMonth(monthKey));
  const throughDate = cappedDay === 0 ? monthStart : dateForDay(monthKey, cappedDay);

  return txList
    .filter((t) => {
      const date = txDateKey(t, monthKey);
      return cappedDay === 0 ? date < monthStart : date <= throughDate;
    })
    .reduce((s, t) => s + t.amount, 0);
}

export function balanceSeries(txList: Transaction[] = [], monthKey: string, todayDay: number): BalancePoint[] {
  const out: BalancePoint[] = [];
  let bal = cumulativeBalance(0, txList, monthKey);
  const totalDays = daysInMonth(monthKey);
  for (let d = 1; d <= totalDays; d++) {
    bal += txByDay(d, txList, monthKey).reduce((s, t) => s + t.amount, 0);
    out.push({ day: d, balance: bal, realized: d <= todayDay });
  }
  return out;
}

export function monthSummary(txList: Transaction[] = [], monthKey: string, todayDay: number): MonthSummary {
  const list = filterByMonth(txList, monthKey);
  const realized = list.filter((t) => t.status === 'done');
  const committed = list.filter((t) => t.status === 'scheduled');
  const projected = list.filter((t) => t.status === 'projected');
  const inFlow = realized.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0);
  const outRealized = -realized.filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0);
  const outCommitted = -committed.filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0);
  const outProjected = -projected.filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0);
  const totalDays = daysInMonth(monthKey);
  const plannedTotal = Math.max(outRealized + outCommitted + outProjected, 1);

  return {
    inFlow,
    outRealized,
    outCommitted,
    outProjected,
    spentTotal: outRealized,
    plannedTotal,
    balanceNow: cumulativeBalance(todayDay, txList, monthKey),
    balanceEOM: cumulativeBalance(totalDays, txList, monthKey),
    daysElapsed: Math.min(todayDay, totalDays),
    daysTotal: totalDays,
  };
}

export function upcomingCommitments(
  fromDay: number,
  days: number,
  txList: Transaction[] = [],
  monthKey: string,
): Transaction[] {
  return filterByMonth(txList, monthKey)
    .filter((t) => t.day >= fromDay && t.day <= fromDay + days && t.amount < 0 && t.status !== 'projected')
    .sort((a, b) => a.day - b.day);
}

export function calendarGrid(monthKey: string): (number | null)[] {
  const startCol = (firstWeekday(monthKey) + 6) % 7;
  const cells: (number | null)[] = [];
  for (let i = 0; i < startCol; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth(monthKey); d++) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

export function categoryDotKind(cat: CategoryKey): string {
  if (cat === 'familia') return 'family';
  if (cat === 'emprestimo') return 'debt';
  if (cat === 'moradia' || cat === 'contas') return 'home';
  return 'misc';
}

export function weekdayName(day: number, monthKey: string): string {
  const [year, month] = monthKey.split('-').map(Number);
  const weekday = new Date(year, month - 1, day).getDay();
  return ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB'][weekday];
}

export function buildCalendarCells(
  selectedDay: number,
  txList: Transaction[] = [],
  monthKey: string,
  todayDay: number,
  balanceForDay: (day: number) => number | null = (day) => cumulativeBalance(day, txList, monthKey),
): CalendarCell[] {
  const grid = calendarGrid(monthKey);
  const dailyBudget = monthSummary(txList, monthKey, todayDay).plannedTotal / daysInMonth(monthKey);
  const now = new Date();
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const isCurrentMonth = monthKey === currentMonth;
  const isPastMonth = monthKey < currentMonth;
  return grid.map((d) => {
    if (d === null)
      return {
        d: null,
        tx: [],
        totals: { income: 0, expense: 0, net: 0, count: 0 },
        cumBal: 0,
        isToday: false,
        isPast: false,
        dots: [],
        heatIntensity: 0,
        commits: [],
        hasCommit: false,
        isScheduled: false,
      };
    const tx = txByDay(d, txList, monthKey);
    const totals = dayTotals(d, txList, monthKey);
    const cumBal = balanceForDay(d);
    const isToday = isCurrentMonth && d === todayDay;
    const isPast = isPastMonth || (isCurrentMonth && d < todayDay);
    const spend = Math.abs(totals.expense);
    const heatIntensity = Math.min(1, spend / (dailyBudget * 2 || 1));
    const dots = tx
      .filter((t) => t.amount < 0)
      .slice(0, 3)
      .map((t) => t.category) as CategoryKey[];
    const commits = tx.filter((t) => t.status === 'scheduled' || t.status === 'projected');
    return {
      d,
      tx,
      totals,
      cumBal,
      isToday,
      isPast,
      dots,
      heatIntensity,
      commits,
      hasCommit: commits.length > 0,
      isScheduled: commits.some((t) => t.status === 'scheduled'),
    };
  });
}
