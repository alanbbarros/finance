import { CashEvent, addDays, daysBetween } from './cash-timeline';
import { UpcomingGroup } from './timeline-lenses';
import { Debt, daysInMonth } from './finance.data';
import { envelopeSpentByCategory } from './budget-plan';

/**
 * "Quanto do meu dinheiro está livre?" — duas respostas, para duas perguntas:
 *
 * 1. Livre até o próximo salário: o saldo de hoje menos tudo que vence até o
 *    dia em que entra o próximo dinheiro. Salário que ainda não caiu não conta.
 * 2. Sobra projetada na janela (30/60/90 dias): saldo + entradas a receber
 *    − contas e faturas conhecidas − o gasto do dia a dia que o orçamento prevê
 *    e que ainda não aconteceu. Sem a última linha a conta fica otimista,
 *    porque as faturas futuras só têm o que já foi comprado.
 */

export interface PlannedMonth {
  /** YYYY-MM */
  month: string;
  /** Teto de gastos do dia a dia (soma dos envelopes do orçamento). */
  ceiling: number;
}

export interface FreeUntilIncome {
  /** Data do próximo dinheiro entrando (null = nada previsto). */
  incomeDate: string | null;
  incomeLabel: string | null;
  incomeAmount: number;
  /** Pagamentos que vencem até a data do próximo dinheiro (inclusive). */
  dueBefore: number;
  dueCount: number;
  free: number | null;
}

export interface SpendingForecastMonth {
  month: string;
  ceiling: number;
  /** Já gasto no mês (só para o mês corrente). */
  spent: number;
  /** Fração do mês coberta pela janela, a partir de hoje. */
  share: number;
  forecast: number;
  /** O teto veio do orçamento de outro mês (cópia do mais recente). */
  borrowed: boolean;
}

export interface HorizonProjection {
  start: string;
  end: string;
  balance: number | null;
  incomes: number;
  incomeCount: number;
  payments: number;
  paymentCount: number;
  /** null = sem orçamento cadastrado. */
  spending: number | null;
  spendingMonths: SpendingForecastMonth[];
  leftover: number | null;
  /** Sobra sem o gasto previsto — o que a tela mostraria se ignorasse o dia a dia. */
  leftoverWithoutSpending: number | null;
}

const round = (v: number) => Math.round(v * 100) / 100;

/** Dinheiro entrando de verdade: entradas a receber, fora repasses e lançamentos já realizados. */
function isPendingIncome(e: CashEvent, today: string): boolean {
  return (
    e.amount > 0 &&
    e.status !== 'done' &&
    (e.type ?? 'regular') === 'regular' &&
    !e.thirdParty &&
    !e.cardId &&
    !!e.date &&
    e.date >= today
  );
}

export function pendingIncomes(events: CashEvent[], today: string, end: string): CashEvent[] {
  return events
    .filter((e) => isPendingIncome(e, today) && e.date! <= end)
    .sort((a, b) => a.date!.localeCompare(b.date!));
}

/** Total devido em grupos de pagamento até `limit` (inclusive). Atrasados sempre entram. */
function dueUntil(groups: UpcomingGroup[], limit: string | null) {
  let total = 0;
  let count = 0;
  for (const g of groups) {
    if (!g.late && limit !== null && g.date > limit) continue;
    total += -g.total;
    count += g.items.length;
  }
  return { total: round(total), count };
}

export function freeUntilNextIncome(
  balance: number | null,
  events: CashEvent[],
  upcoming: UpcomingGroup[],
  today: string,
): FreeUntilIncome {
  const next =
    events.filter((e) => isPendingIncome(e, today)).sort((a, b) => a.date!.localeCompare(b.date!))[0] ?? null;
  const due = dueUntil(upcoming, next?.date ?? null);
  return {
    incomeDate: next?.date ?? null,
    incomeLabel: next?.label ?? null,
    incomeAmount: next?.amount ?? 0,
    dueBefore: due.total,
    dueCount: due.count,
    free: balance === null ? null : round(balance - due.total),
  };
}

/** Orçamento de cada mês; meses sem plano herdam o mais recente anterior (ou o primeiro posterior). */
export function ceilingFor(plans: PlannedMonth[], month: string): { ceiling: number; borrowed: boolean } | null {
  const usable = plans.filter((p) => p.ceiling > 0).sort((a, b) => a.month.localeCompare(b.month));
  if (!usable.length) return null;
  const exact = usable.find((p) => p.month === month);
  if (exact) return { ceiling: exact.ceiling, borrowed: false };
  const before = [...usable].reverse().find((p) => p.month < month);
  return { ceiling: (before ?? usable[0]).ceiling, borrowed: true };
}

/**
 * Quanto do teto do orçamento ainda vai ser gasto entre hoje e `end`.
 * Mês corrente: o que resta do teto (teto − já gasto), proporcional aos dias
 * que a janela cobre do resto do mês. Meses seguintes: teto proporcional.
 * Conta como saída da conta mesmo que parte vire fatura depois — é dinheiro
 * que já tem destino.
 */
export function spendingForecast(
  plans: PlannedMonth[],
  transactions: CashEvent[],
  debts: Debt[],
  today: string,
  end: string,
): SpendingForecastMonth[] | null {
  if (!plans.some((p) => p.ceiling > 0)) return null;
  const out: SpendingForecastMonth[] = [];
  let cursor = today.slice(0, 7);
  const last = end.slice(0, 7);
  while (cursor <= last) {
    const plan = ceilingFor(plans, cursor)!;
    const total = daysInMonth(cursor);
    const monthStart = `${cursor}-01`;
    const monthEnd = `${cursor}-${String(total).padStart(2, '0')}`;
    const from = today > monthStart ? today : monthStart;
    const to = end < monthEnd ? end : monthEnd;
    const covered = Math.max(0, daysBetween(from, to) + 1);
    const isCurrent = cursor === today.slice(0, 7);
    // No mês corrente, a proporção é sobre os dias que ainda faltam (hoje incluso).
    const base = isCurrent ? daysBetween(today, monthEnd) + 1 : total;
    const share = base > 0 ? Math.min(1, covered / base) : 0;
    const spent = isCurrent
      ? round(Object.values(envelopeSpentByCategory(transactions, debts, cursor)).reduce((s, v) => s + v, 0))
      : 0;
    const remaining = Math.max(0, plan.ceiling - spent);
    out.push({
      month: cursor,
      ceiling: plan.ceiling,
      spent,
      share,
      forecast: round(remaining * share),
      borrowed: plan.borrowed,
    });
    const [y, m] = cursor.split('-').map(Number);
    cursor = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  }
  return out;
}

export function projectHorizon(args: {
  balance: number | null;
  events: CashEvent[];
  transactions: CashEvent[];
  debts: Debt[];
  upcoming: UpcomingGroup[];
  plans: PlannedMonth[];
  today: string;
  days: number;
}): HorizonProjection {
  const end = addDays(args.today, args.days);
  const incomes = pendingIncomes(args.events, args.today, end);
  const incomeTotal = round(incomes.reduce((s, e) => s + e.amount, 0));
  const due = dueUntil(args.upcoming, end);
  const months = spendingForecast(args.plans, args.transactions, args.debts, args.today, end);
  const spending = months ? round(months.reduce((s, m) => s + m.forecast, 0)) : null;
  const withoutSpending = args.balance === null ? null : round(args.balance + incomeTotal - due.total);
  return {
    start: args.today,
    end,
    balance: args.balance,
    incomes: incomeTotal,
    incomeCount: incomes.length,
    payments: due.total,
    paymentCount: due.count,
    spending,
    spendingMonths: months ?? [],
    leftover: withoutSpending === null || spending === null ? null : round(withoutSpending - spending),
    leftoverWithoutSpending: withoutSpending,
  };
}
