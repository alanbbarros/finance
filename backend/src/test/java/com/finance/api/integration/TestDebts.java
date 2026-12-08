package com.finance.api.integration;

import com.finance.api.debt.Debt;
import com.finance.api.debt.DebtInstallment;
import java.math.BigDecimal;
import java.time.LocalDate;

/** Monta dívidas fictícias com parcelas mensais. */
final class TestDebts {

    private TestDebts() {}

    static Debt debt(String label, int installments, String monthly, LocalDate firstDue) {
        BigDecimal amount = new BigDecimal(monthly);
        Debt debt = new Debt();
        debt.setLabel(label);
        debt.setCreditor("Banco Fictício");
        debt.setCategory("dividas");
        debt.setMonthlyAmount(amount);
        debt.setTotalInstallments(installments);
        debt.setTotalAmount(amount.multiply(BigDecimal.valueOf(installments)));
        debt.setOriginalAmount(debt.getTotalAmount());
        debt.setNextDueDate(firstDue);
        for (int n = 0; n < installments; n++) {
            DebtInstallment installment = new DebtInstallment();
            installment.setDebt(debt);
            installment.setSequenceNo(n + 1);
            installment.setDueDate(firstDue.plusMonths(n));
            installment.setPlannedAmount(amount);
            installment.setStatus("pending");
            debt.getInstallments().add(installment);
        }
        return debt;
    }
}
