import type { PendingConfirmation, SpendingForecastMonth } from '../services/api/projection-api.service';
import { CashEvent, addDays, daysBetween } from './cash-timeline';
import { Debt, daysInMonth } from './finance.data';
import { Commitment, spendingItems, upcomingPayments } from './timeline-lenses';

/**
 * "Como vou estar nos dias 15 e 30?" — o dinheiro gira em ciclos: o salário
 * entra no dia 15 (adiantamento) e no dia 30, e as faturas vencem no dia 15.
 * Cada ponto de controle fecha um ciclo e responde três perguntas:
 *
 * 1. Saldo no fim do dia de pagamento, já com o que entra e o que vence.
 * 2. Saúde: o menor saldo do ciclo (em geral, a véspera do salário).
 * 3. Andamento: quanto o saldo subiu ou caiu desde o ponto anterior.
 *
 * O gasto do dia a dia entra como estimativa: pelo teto do Orçamento, se
 * houver, ou pelo ritmo real dos últimos dias. Sem isso as faturas futuras só
 * teriam o que já foi comprado e a projeção sairia otimista.
 *
 * As parcelas são as mesmas de GET /projection (saldo + entradas a receber −
 * contas − teto do Orçamento): com orçamento, o saldo de um ponto é o
 * `horizon.leftover` do backend para aquela data. O que está atrasado e não
 * foi marcado conta dos dois lados: a conta sai hoje; a entrada só entra no
 * primeiro dia de pagamento, para não esconder um aperto antes dele.
 */

/** Dias do mês em que o dinheiro gira (o 30 vira o último dia em fevereiro). */
export const PAYDAYS = [15, 30] as const;

/** Janela do ritmo de gasto, em dias. */
export const PACE_WINDOW = 60;
/** Histórico mínimo para estimar o ritmo. */
const PACE_MIN_DAYS = 14;
/** Até onde há lançamentos agendados (materialização das recorrências). É a janela pedida ao backend. */
export const PAYDAY_HORIZON_DAYS = 90;
/** Salário até 4 dias antes ou depois do dia nominal conta para aquele dia. */
const SALARY_SLACK = 4;

export type PaydayTone = 'ok' | 'tight' | 'short';
export type SpendingMode = 'budget' | 'pace' | 'none';

export interface PaydayFlow {
  id: string;
  date: string;
  label: string;
  /** Valor positivo: quanto entra (receitas) ou quanto sai (contas e faturas). */
  amount: number;
  late?: boolean;
}

export interface PaydayCheckpoint {
  /** Dia de pagamento que fecha o ciclo. */
  date: string;
  /** Primeiro dia do ciclo (hoje, no primeiro). */
  start: string;
  daysAway: number;
  incomes: PaydayFlow[];
  incomeTotal: number;
  invoices: PaydayFlow[];
  invoiceTotal: number;
  bills: PaydayFlow[];
  billTotal: number;
  /** Gasto do dia a dia estimado para o ciclo. */
  spending: number;
  /** Saldo previsto no fim do dia, com o dia a dia estimado. */
  balance: number | null;
  /** O mesmo saldo sem o dia a dia: só o que já está lançado. */
  balanceWithoutSpending: number | null;
  /** Diferença para o ponto anterior (no primeiro, para o saldo de hoje). */
  change: number | null;
  /** Menor saldo do ciclo. */
  low: { date: string; balance: number } | null;
  tone: PaydayTone;
}

export interface PaydayOutlook {
  checkpoints: PaydayCheckpoint[];
  /** Saldo previsto dia a dia, de hoje ao último ponto (com o dia a dia). */
  series: { date: string; balance: number }[];
  spending: { mode: SpendingMode; daily: number | null; window: number };
  /** Abaixo disso o ciclo fica "apertado": 10% do que entra por mês. */
  threshold: number;
}

const round = (v: number) => Math.round(v * 100) / 100;
const lastDay = (month: string) => daysInMonth(month);

/** Dinheiro a receber de hoje em diante: fora repasses, terceiros, cartão e o já realizado. */
function pendingIncomes(events: CashEvent[], today: string, end: string): CashEvent[] {
  return events
    .filter(
      (e) =>
        e.amount > 0 &&
        e.status !== 'done' &&
        (e.type ?? 'regular') === 'regular' &&
        !e.thirdParty &&
        !e.cardId &&
        e.date >= today &&
        e.date <= end,
    )
    .sort((a, b) => a.date.localeCompare(b.date));
}

function nextMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

/**
 * Datas dos próximos dias de pagamento. Um salário que cai perto do dia
 * nominal (fim de semana, feriado) puxa o ponto para depois dele, para que o
 * saldo do ponto já tenha o dinheiro e as faturas do dia.
 */
export function paydayDates(events: CashEvent[], today: string, count: number): string[] {
  const limit = addDays(today, PAYDAY_HORIZON_DAYS);
  const salaries = pendingIncomes(events, today, limit)
    .filter((e) => e.category === 'salary')
    .map((e) => e.date);
  const out: string[] = [];
  let month = today.slice(0, 7);
  while (out.length < count) {
    for (const day of PAYDAYS) {
      const nominal = `${month}-${String(Math.min(day, lastDay(month))).padStart(2, '0')}`;
      const near = salaries.filter((d) => Math.abs(daysBetween(nominal, d)) <= SALARY_SLACK);
      const date = near.reduce((latest, d) => (d > latest ? d : latest), nominal);
      if (date < today || date > limit || out.includes(date) || (out.length && date <= out[out.length - 1])) continue;
      out.push(date);
      if (out.length === count) break;
    }
    if (month > limit.slice(0, 7)) break;
    month = nextMonth(month);
  }
  return out;
}

/**
 * Começo do ciclo em andamento: o último dia de pagamento que já passou (15 ou
 * 30) antes de `next`. No dia 31 é o 30 do próprio mês, não o 15.
 */
export function cycleStart(today: string, next: string): string {
  const month = today.slice(0, 7);
  const previous = addDays(`${month}-01`, -1).slice(0, 7);
  const passed = [previous, month]
    .flatMap((m) => PAYDAYS.map((day) => `${m}-${String(Math.min(day, lastDay(m))).padStart(2, '0')}`))
    // O próprio `next` pode estar deslocado pelo salário: o nominal dele não abre o ciclo.
    .filter((date) => date <= today && daysBetween(date, next) > SALARY_SLACK);
  return passed[passed.length - 1];
}

/**
 * Estimativa do gasto do dia a dia, por dia, de hoje até `end`.
 * Orçamento (`months`, do backend): no mês corrente, o que resta do teto
 * dividido pelos dias que faltam; nos seguintes, o teto pelos dias do mês.
 * Ritmo: média do gasto realizado (fora contas fixas) nos últimos 60 dias,
 * descontado do que já está agendado para o dia.
 */
export function dailySpending(args: {
  events: CashEvent[];
  transactions: CashEvent[];
  debts: Debt[];
  months: SpendingForecastMonth[];
  today: string;
  end: string;
}): { mode: SpendingMode; daily: number | null; window: number; perDay: Map<string, number> } {
  const { events, transactions, debts, months, today, end } = args;
  const perDay = new Map<string, number>();
  const length = Math.max(0, daysBetween(today, end) + 1);

  if (months.length) {
    const byMonth = new Map(months.map((m) => [m.month, m]));
    const month = today.slice(0, 7);
    for (let i = 0; i < length; i++) {
      const date = addDays(today, i);
      const m = date.slice(0, 7);
      const plan = byMonth.get(m);
      if (!plan) continue;
      const rate =
        m === month
          ? Math.max(0, plan.ceiling - plan.spent) / (daysBetween(today, `${m}-${lastDay(m)}`) + 1)
          : plan.ceiling / lastDay(m);
      perDay.set(date, rate);
    }
    const daily = round(perDay.get(today) ?? 0);
    return { mode: 'budget', daily, window: 0, perDay };
  }

  const dated = transactions.filter((t) => t.date && t.date < today).map((t) => t.date);
  const first = dated.reduce((min, d) => (d < min ? d : min), today);
  const window = Math.min(PACE_WINDOW, daysBetween(first, today));
  if (window < PACE_MIN_DAYS) return { mode: 'none', daily: null, window, perDay };

  const items = spendingItems(events, debts, { start: addDays(today, -window), end });
  let past = 0;
  const booked = new Map<string, number>();
  for (const item of items) {
    if (item.fixed) continue;
    if (item.date < today) {
      if (!item.pending) past += item.amount;
    } else {
      booked.set(item.date, (booked.get(item.date) ?? 0) + item.amount);
    }
  }
  const pace = past / window;
  for (let i = 0; i < length; i++) {
    const date = addDays(today, i);
    perDay.set(date, Math.max(0, pace - (booked.get(date) ?? 0)));
  }
  return { mode: 'pace', daily: round(pace), window, perDay };
}

function flow(item: Commitment): PaydayFlow {
  return { id: item.id, date: item.date, label: item.label, amount: round(-item.amount), late: item.status === 'late' };
}

const sum = (flows: PaydayFlow[]) => round(flows.reduce((s, f) => s + f.amount, 0));

export function paydayOutlook(args: {
  balance: number | null;
  events: CashEvent[];
  transactions: CashEvent[];
  debts: Debt[];
  /** Teto e gasto de cada mês (`horizon.spendingMonths`); vazio = sem orçamento. */
  months: SpendingForecastMonth[];
  /** Entradas atrasadas ainda não marcadas como recebidas (`pendingConfirmations`). */
  overdueIncomes?: Pick<PendingConfirmation, 'id' | 'date' | 'label' | 'amount'>[];
  today: string;
  count?: number;
}): PaydayOutlook {
  const { balance, events, transactions, debts, months, today } = args;
  const dates = paydayDates(events, today, args.count ?? 6);
  const spendingInfo = { mode: 'none' as SpendingMode, daily: null as number | null, window: 0 };
  if (!dates.length) return { checkpoints: [], series: [], spending: spendingInfo, threshold: 0 };
  const end = dates[dates.length - 1];

  const incomes = pendingIncomes(events, today, end).map<PaydayFlow>((e) => ({
    id: e.id,
    date: e.date,
    label: e.label,
    amount: round(e.amount),
  }));
  const overdue = (args.overdueIncomes ?? []).map<PaydayFlow>((e) => ({
    id: e.id,
    date: e.date,
    label: e.label,
    amount: round(e.amount),
    late: true,
  }));
  const payable = upcomingPayments(events, debts, today, daysBetween(today, end), Infinity).flatMap((g) => g.items);
  const spending = dailySpending({ events, transactions, debts, months, today, end });

  // Saldo previsto dia a dia: hoje + entradas − contas (faturas, fixas e parcelas) − dia a dia.
  const delta = new Map<string, number>();
  const move = (date: string, amount: number) => delta.set(date, (delta.get(date) ?? 0) + amount);
  for (const f of incomes) move(f.date, f.amount);
  for (const f of overdue) move(dates[0], f.amount);
  for (const item of payable) move(item.date < today ? today : item.date, item.amount);

  const series: { date: string; balance: number; plain: number; spent: number }[] = [];
  if (balance !== null) {
    let plain = balance;
    let spent = 0;
    for (let date = today; date <= end; date = addDays(date, 1)) {
      plain = round(plain + (delta.get(date) ?? 0));
      spent += spending.perDay.get(date) ?? 0;
      series.push({ date, plain, balance: round(plain - spent), spent });
    }
  }
  const at = (date: string) => series.find((p) => p.date === date) ?? null;

  const span = Math.max(1, (daysBetween(today, end) + 1) / 30.4);
  const threshold = round((sum(incomes) / span) * 0.1);

  let previousEnd: string | null = null;
  let previousBalance = balance;
  const checkpoints = dates.map<PaydayCheckpoint>((date) => {
    const start = previousEnd ? addDays(previousEnd, 1) : today;
    const inCycle = (d: string) => (previousEnd === null ? d <= date : d > previousEnd && d <= date);
    const items = payable.filter((item) => inCycle(item.date));
    const invoices = items.filter((item) => item.kind === 'invoice').map(flow);
    const bills = items.filter((item) => item.kind !== 'invoice').map(flow);
    const cycleIncomes = [...(previousEnd === null ? overdue : []), ...incomes.filter((f) => inCycle(f.date))];
    const point = at(date);
    const before = previousEnd ? at(previousEnd) : null;
    const cycleDays = series.filter((p) => p.date >= start && p.date <= date);
    const lowest = cycleDays.reduce<(typeof series)[number] | null>(
      (min, p) => (min === null || p.balance < min.balance ? p : min),
      null,
    );
    const pointBalance = point?.balance ?? null;
    const tone: PaydayTone =
      lowest === null ? 'ok' : lowest.balance < 0 ? 'short' : lowest.balance < threshold ? 'tight' : 'ok';
    const checkpoint: PaydayCheckpoint = {
      date,
      start,
      daysAway: daysBetween(today, date),
      incomes: cycleIncomes,
      incomeTotal: sum(cycleIncomes),
      invoices,
      invoiceTotal: sum(invoices),
      bills,
      billTotal: sum(bills),
      spending: round((point?.spent ?? 0) - (before?.spent ?? 0)),
      balance: pointBalance,
      balanceWithoutSpending: point?.plain ?? null,
      change: pointBalance === null || previousBalance === null ? null : round(pointBalance - previousBalance),
      low: lowest ? { date: lowest.date, balance: lowest.balance } : null,
      tone,
    };
    previousEnd = date;
    previousBalance = pointBalance;
    return checkpoint;
  });

  return {
    checkpoints,
    series: series.map(({ date, balance }) => ({ date, balance })),
    spending: { mode: spending.mode, daily: spending.daily, window: spending.window },
    threshold,
  };
}
