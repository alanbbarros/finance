import { Debt, Transaction, daysInMonth } from './finance.data';

/**
 * Derivacoes do "plano do mes": a base do orcamento nao e digitada, e lida da
 * realidade ja cadastrada (recorrencias materializadas, dividas, acerto).
 * Usada tanto pela pagina de orcamento quanto pela visao geral, para que as
 * duas telas contem exatamente a mesma historia.
 */

/** Prioridade de um envelope: o inegociavel, o ajustavel e o respiro consciente. */
export type EnvelopePriority = 'essencial' | 'flexivel' | 'superfluo';

export const PRIORITY_ORDER: EnvelopePriority[] = ['essencial', 'flexivel', 'superfluo'];

export const PRIORITY_META: Record<EnvelopePriority, { label: string; hint: string; short: string }> = {
  essencial: {
    label: 'Essencial',
    short: 'ess',
    hint: 'Nao da para cortar: mercado, remedio, transporte para trabalhar.',
  },
  flexivel: { label: 'Flexível', short: 'flex', hint: 'Da para apertar se o mes pedir: pode encolher sem drama.' },
  superfluo: {
    label: 'Supérfluo',
    short: 'sup',
    hint: 'Respiro consciente: melhor um teto pequeno do que fingir que nao existe.',
  },
};

export interface TxLike extends Transaction {
  id?: string;
}

export interface DerivedIncome {
  label: string;
  day: number;
  amount: number;
  realized: boolean;
}

/** Por onde o compromisso sai: caixa, fatura do cartao, Pix do acerto ou folha. */
export type CommitmentVia = 'caixa' | 'cartao' | 'acerto' | 'salario';

export interface DerivedCommitment {
  label: string;
  day: number;
  amount: number;
  via: CommitmentVia;
  /** Parcela ja paga/adiantada ou lancamento realizado. */
  done: boolean;
}

export interface MonthBase {
  incomes: DerivedIncome[];
  incomeTotal: number;
  fixos: DerivedCommitment[];
  fixosTotal: number;
  dividas: DerivedCommitment[];
  dividasTotal: number;
  /** Consignado: o salario registrado ja e liquido — informativo, nao subtrai. */
  payroll: DerivedCommitment[];
  payrollTotal: number;
  /** Fixos + dividas do mes (sem consignado). */
  committedTotal: number;
  /** Verba livre: renda - compromissos. Negativa = mes comeca no vermelho. */
  available: number;
}

function txDateKey(t: Transaction, monthKey: string): string {
  return t.date ?? `${monthKey}-${String(t.day).padStart(2, '0')}`;
}

/**
 * Transacoes geradas por pagamento/adiantamento de parcela de divida. A marca
 * no lancamento cobre a divida excluida, que nao tem mais parcelas aqui.
 */
export function debtTransactionIds(debts: Debt[], transactions: TxLike[] = []): Set<string> {
  const out = new Set<string>();
  for (const t of transactions) {
    if (t.debtPayment && t.id) out.add(t.id);
  }
  for (const debt of debts) {
    for (const inst of debt.installments) {
      if (inst.transactionId) out.add(inst.transactionId);
    }
  }
  return out;
}

/**
 * Base do mes em competencia: renda prevista (entradas reais + agendadas),
 * fixos recorrentes (cartao conta na data da compra) e parcelas de divida
 * com vencimento no mes.
 */
export function deriveMonthBase(transactions: TxLike[], debts: Debt[], monthKey: string): MonthBase {
  const inMonth = (t: Transaction) => txDateKey(t, monthKey).startsWith(monthKey);

  const incomes: DerivedIncome[] = transactions
    .filter(
      (t) =>
        inMonth(t) && t.amount > 0 && t.status !== 'projected' && (t.type ?? 'regular') === 'regular' && !t.thirdParty,
    )
    .map((t) => ({ label: t.label, day: t.day, amount: t.amount, realized: t.status === 'done' }))
    .sort((a, b) => a.day - b.day);

  const fixos: DerivedCommitment[] = transactions
    .filter((t) => inMonth(t) && t.amount < 0 && t.status !== 'projected' && !!t.recurringId && !t.thirdParty)
    .map((t) => ({
      label: t.label,
      day: t.day,
      amount: -t.amount,
      via: (t.cardId ? 'cartao' : 'caixa') as CommitmentVia,
      done: t.status === 'done',
    }))
    .sort((a, b) => a.day - b.day);

  const dividas: DerivedCommitment[] = [];
  const payroll: DerivedCommitment[] = [];
  for (const debt of debts) {
    for (const inst of debt.installments) {
      if (!inst.dueDate.startsWith(monthKey)) continue;
      const item: DerivedCommitment = {
        label: `${debt.label} · ${inst.sequenceNo}/${debt.totalInstallments}`,
        day: Number(inst.dueDate.slice(8, 10)),
        amount: inst.plannedAmount,
        via: debt.payrollDeducted ? 'salario' : debt.settlement ? 'acerto' : debt.cardId ? 'cartao' : 'caixa',
        done: inst.status !== 'pending',
      };
      (debt.payrollDeducted ? payroll : dividas).push(item);
    }
  }
  dividas.sort((a, b) => a.day - b.day);
  payroll.sort((a, b) => a.day - b.day);

  const sum = (list: { amount: number }[]) => list.reduce((s, i) => s + i.amount, 0);
  const incomeTotal = sum(incomes);
  const fixosTotal = sum(fixos);
  const dividasTotal = sum(dividas);
  const committedTotal = fixosTotal + dividasTotal;

  return {
    incomes,
    incomeTotal,
    fixos,
    fixosTotal,
    dividas,
    dividasTotal,
    payroll,
    payrollTotal: sum(payroll),
    committedTotal,
    available: incomeTotal - committedTotal,
  };
}

/**
 * Gasto livre por categoria, em competencia: o que come os envelopes.
 * Fica de fora tudo que ja e compromisso ou repasse — fixos recorrentes,
 * parcelas de divida, compras do pai, pagamento de fatura e acerto.
 */
export function envelopeActivity(transactions: TxLike[], debts: Debt[], monthKey: string): TxLike[] {
  const debtTx = debtTransactionIds(debts, transactions);
  return transactions.filter(
    (t) =>
      txDateKey(t, monthKey).startsWith(monthKey) &&
      t.amount < 0 &&
      !t.thirdParty &&
      (t.type ?? 'regular') === 'regular' &&
      !t.recurringId &&
      !(t.id && debtTx.has(t.id)) &&
      // Saldo importado da fatura, sem compra ou categoria associada.
      !(t.cardId && t.status === 'projected' && !t.category),
  );
}

export function envelopeSpentByCategory(
  transactions: TxLike[],
  debts: Debt[],
  monthKey: string,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const t of envelopeActivity(transactions, debts, monthKey)) {
    if (t.status === 'projected') continue;
    out[t.category] = (out[t.category] ?? 0) + -t.amount;
  }
  return out;
}

export function budgetCategoryActivity(transactions: TxLike[], debts: Debt[], month: string, today: string) {
  const byCategory = new Map<string, { spent: number; pending: number }>();
  for (const transaction of envelopeActivity(transactions, debts, month)) {
    const activity = byCategory.get(transaction.category) ?? { spent: 0, pending: 0 };
    const realized = transaction.status === 'done' && txDateKey(transaction, month) <= today;
    const key = realized ? 'spent' : 'pending';
    activity[key] = Math.round((activity[key] - transaction.amount) * 100) / 100;
    byCategory.set(transaction.category, activity);
  }
  return byCategory;
}

export function categoryLimitBalance(limit: number, spent: number, pending: number) {
  return Math.round((limit - spent - pending) * 100) / 100;
}

export interface MonthProgress {
  elapsed: number;
  total: number;
  pct: number;
}

/** Quanto do mes ja passou — para comparar ritmo de gasto com ritmo do calendario. */
export function monthProgress(monthKey: string, todayIso: string): MonthProgress {
  const total = daysInMonth(monthKey);
  const currentMonth = todayIso.slice(0, 7);
  const elapsed =
    monthKey < currentMonth ? total : monthKey > currentMonth ? 0 : Math.min(total, Number(todayIso.slice(8, 10)));
  return { elapsed, total, pct: Math.min(100, (elapsed / total) * 100) };
}
