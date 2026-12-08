import { Debt, DebtInstallment } from './finance.data';

export interface DebtInsights {
  paidAmount: number;
  remainingAmount: number;
  projectedTotalAmount: number;
  savedAmount: number;
  completedCount: number;
  advancedCount: number;
  progressPercent: number;
  projectedPayoffDate: string | null;
}

export interface AdvanceSelection {
  installments: DebtInstallment[];
  plannedAmount: number;
}

export function debtInsights(debt: Debt): DebtInsights {
  const completed = debt.installments.filter(i => i.status !== 'pending');
  const pending = debt.installments.filter(i => i.status === 'pending');
  const advanced = completed.filter(i => i.status === 'advanced');
  const paidAmount = sum(completed.map(i => i.paidAmount ?? 0));
  const remainingAmount = sum(pending.map(i => i.plannedAmount));
  const savedAmount = Math.max(
    0,
    sum(advanced.map(i => i.plannedAmount)) - sum(advanced.map(i => i.paidAmount ?? 0)),
  );

  return {
    paidAmount,
    remainingAmount,
    projectedTotalAmount: paidAmount + remainingAmount,
    savedAmount,
    completedCount: completed.length,
    advancedCount: advanced.length,
    progressPercent: debt.totalInstallments
      ? Math.round((completed.length / debt.totalInstallments) * 100)
      : 0,
    projectedPayoffDate: pending.length
      ? [...pending].sort((a, b) => a.dueDate.localeCompare(b.dueDate)).at(-1)!.dueDate
      : null,
  };
}

/** Resolve a antecipacao sempre da ultima parcela aberta para tras. */
export function lastPendingInstallments(debt: Debt, quantity: number): AdvanceSelection {
  const pending = debt.installments
    .filter(i => i.status === 'pending')
    .sort((a, b) => a.sequenceNo - b.sequenceNo);
  const safeQuantity = Math.min(Math.max(Math.trunc(quantity), 0), pending.length);
  const installments = safeQuantity ? pending.slice(-safeQuantity) : [];
  return {
    installments,
    plannedAmount: sum(installments.map(i => i.plannedAmount)),
  };
}

function sum(values: number[]): number {
  return Math.round(values.reduce((total, value) => total + value, 0) * 100) / 100;
}
