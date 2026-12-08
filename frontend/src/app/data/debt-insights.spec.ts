import { describe, expect, it } from 'vitest';
import { Debt } from './finance.data';
import { debtInsights, lastPendingInstallments } from './debt-insights';

function loan(): Debt {
  return {
    id: 'debt-1',
    label: 'Empréstimo',
    creditor: 'Banco',
    originalAmount: 2400,
    totalAmount: 2800,
    paidAmount: 1350,
    remainingAmount: 700,
    projectedTotalAmount: 2050,
    savedAmount: 750,
    totalInstallments: 4,
    paidInstallments: 3,
    monthlyAmount: 700,
    nextDueDate: '2026-08-10',
    projectedPayoffDate: '2026-08-10',
    category: 'emprestimo',
    priority: true,
    payrollDeducted: false,
    settlement: false,
    installments: [
      { id: '1', sequenceNo: 1, dueDate: '2026-05-10', plannedAmount: 700, paidAmount: 700, status: 'paid' },
      { id: '2', sequenceNo: 2, dueDate: '2026-06-10', plannedAmount: 700, status: 'pending' },
      { id: '3', sequenceNo: 3, dueDate: '2026-07-10', plannedAmount: 700, paidAmount: 650, status: 'advanced' },
      { id: '4', sequenceNo: 4, dueDate: '2026-08-10', plannedAmount: 700, paidAmount: 0, status: 'advanced' },
    ],
  };
}

describe('debt insights', () => {
  it('uses real advance payments to project cost and savings', () => {
    const insights = debtInsights(loan());

    expect(insights.paidAmount).toBe(1350);
    expect(insights.remainingAmount).toBe(700);
    expect(insights.projectedTotalAmount).toBe(2050);
    expect(insights.savedAmount).toBe(750);
    expect(insights.advancedCount).toBe(2);
    expect(insights.progressPercent).toBe(75);
  });

  it('selects pending installments from the end of the schedule', () => {
    const debt = loan();
    debt.installments[2] = { ...debt.installments[2], status: 'pending', paidAmount: null };
    debt.installments[3] = { ...debt.installments[3], status: 'pending', paidAmount: null };

    const selection = lastPendingInstallments(debt, 2);

    expect(selection.installments.map((i) => i.sequenceNo)).toEqual([3, 4]);
    expect(selection.plannedAmount).toBe(1400);
  });
});
