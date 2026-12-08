package com.finance.api.debt;

public final class DebtAggregates {

    private DebtAggregates() {
    }

    /** Recalcula paidInstallments e nextDueDate a partir do estado das parcelas. */
    public static void refresh(Debt debt) {
        long paid = debt.getInstallments().stream()
                .filter(i -> !"pending".equals(i.getStatus()))
                .count();
        debt.setPaidInstallments((int) paid);
        debt.getInstallments().stream()
                .filter(i -> "pending".equals(i.getStatus()))
                .findFirst()
                .ifPresent(next -> debt.setNextDueDate(next.getDueDate()));
    }
}
