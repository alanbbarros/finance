package com.finance.api.debt;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.time.LocalDate;

import org.junit.jupiter.api.Test;

class DebtAggregatesTest {

    private DebtInstallment installment(int seq, String status, LocalDate dueDate) {
        DebtInstallment installment = new DebtInstallment();
        installment.setSequenceNo(seq);
        installment.setStatus(status);
        installment.setDueDate(dueDate);
        installment.setPlannedAmount(new BigDecimal("500.00"));
        return installment;
    }

    @Test
    void refreshCountsPaidAndAdvancedAsCompleted() {
        Debt debt = new Debt();
        debt.getInstallments().add(installment(1, "paid", LocalDate.of(2026, 5, 10)));
        debt.getInstallments().add(installment(2, "advanced", LocalDate.of(2026, 6, 10)));
        debt.getInstallments().add(installment(3, "pending", LocalDate.of(2026, 7, 10)));
        debt.getInstallments().add(installment(4, "pending", LocalDate.of(2026, 8, 10)));

        DebtAggregates.refresh(debt);

        assertThat(debt.getPaidInstallments()).isEqualTo(2);
        assertThat(debt.getNextDueDate()).isEqualTo(LocalDate.of(2026, 7, 10));
    }

    @Test
    void refreshKeepsNextDueDateWhenNothingIsPending() {
        Debt debt = new Debt();
        debt.setNextDueDate(LocalDate.of(2026, 6, 10));
        debt.getInstallments().add(installment(1, "paid", LocalDate.of(2026, 5, 10)));
        debt.getInstallments().add(installment(2, "paid", LocalDate.of(2026, 6, 10)));

        DebtAggregates.refresh(debt);

        assertThat(debt.getPaidInstallments()).isEqualTo(2);
        assertThat(debt.getNextDueDate()).isEqualTo(LocalDate.of(2026, 6, 10));
    }
}
