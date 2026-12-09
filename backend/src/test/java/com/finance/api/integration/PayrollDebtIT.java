package com.finance.api.integration;

import static org.assertj.core.api.Assertions.assertThat;

import com.finance.api.debt.Debt;
import com.finance.api.debt.DebtInstallment;
import com.finance.api.debt.DebtRepository;
import com.finance.api.debt.PayrollDebtService;
import com.finance.api.support.PostgresIntegrationTest;
import com.finance.api.transaction.TransactionRepository;
import java.time.LocalDate;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

/** Consignado: a parcela vencida dá baixa sozinha e nunca gera evento de caixa. */
class PayrollDebtIT extends PostgresIntegrationTest {

    @Autowired
    DebtRepository debts;

    @Autowired
    TransactionRepository transactions;

    @Autowired
    PayrollDebtService service;

    @Test
    void settlesOnlyDueInstallmentsWithoutTouchingCash() {
        Debt debt = TestDebts.debt("Consignado", 3, "100.00", LocalDate.of(2026, 1, 5));
        debt.setPayrollDeducted(true);
        debts.saveAndFlush(debt);

        service.settleDueInstallments(LocalDate.of(2026, 2, 5)); // vencimento da 2ª parcela
        flushAndClear();

        Debt reloaded = debts.findById(debt.getId()).orElseThrow();
        assertThat(reloaded.getInstallments())
                .extracting(DebtInstallment::getStatus)
                .containsExactly("paid", "paid", "pending");
        DebtInstallment first = reloaded.getInstallments().get(0);
        assertThat(first.getPaidAt()).isEqualTo(first.getDueDate());
        assertThat(first.getPaidAmount()).isEqualByComparingTo(first.getPlannedAmount());
        assertThat(reloaded.getPaidInstallments()).isEqualTo(2);
        assertThat(reloaded.getNextDueDate()).isEqualTo(LocalDate.of(2026, 3, 5));
        assertThat(transactions.count()).isZero();
    }
}
