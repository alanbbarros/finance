package com.finance.api.debt;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;

class PayrollDebtServiceTest {

    private final DebtRepository debtRepository = mock(DebtRepository.class);
    private final PayrollDebtService service = new PayrollDebtService(debtRepository);

    private Debt payrollDebt() {
        Debt debt = new Debt();
        debt.setLabel("Consignado");
        debt.setPayrollDeducted(true);
        debt.setTotalInstallments(3);
        debt.setMonthlyAmount(new BigDecimal("1000.00"));
        for (int i = 1; i <= 3; i++) {
            DebtInstallment installment = new DebtInstallment();
            installment.setDebt(debt);
            installment.setSequenceNo(i);
            installment.setDueDate(LocalDate.of(2026, 4 + i, 30));
            installment.setPlannedAmount(new BigDecimal("1000.00"));
            debt.getInstallments().add(installment);
        }
        return debt;
    }

    @Test
    void settlesDueInstallmentsWithoutCashEvents() {
        Debt debt = payrollDebt();
        when(debtRepository.findByPayrollDeductedTrue()).thenReturn(List.of(debt));
        when(debtRepository.save(any(Debt.class))).thenAnswer(inv -> inv.getArgument(0));

        service.settleDueInstallments(LocalDate.of(2026, 6, 30));

        assertThat(debt.getInstallments().get(0).getStatus()).isEqualTo("paid");
        assertThat(debt.getInstallments().get(0).getPaidAt()).isEqualTo(LocalDate.of(2026, 5, 30));
        assertThat(debt.getInstallments().get(1).getStatus()).isEqualTo("paid");
        assertThat(debt.getInstallments().get(2).getStatus()).isEqualTo("pending");
        assertThat(debt.getInstallments())
                .allSatisfy(i -> assertThat(i.getTransaction()).isNull());
        assertThat(debt.getPaidInstallments()).isEqualTo(2);
        assertThat(debt.getNextDueDate()).isEqualTo(LocalDate.of(2026, 7, 30));
        verify(debtRepository).save(debt);
    }

    @Test
    void doesNothingWhenNoInstallmentIsDue() {
        Debt debt = payrollDebt();
        when(debtRepository.findByPayrollDeductedTrue()).thenReturn(List.of(debt));

        service.settleDueInstallments(LocalDate.of(2026, 5, 1));

        assertThat(debt.getInstallments())
                .allSatisfy(i -> assertThat(i.getStatus()).isEqualTo("pending"));
        verify(debtRepository, never()).save(any(Debt.class));
    }
}
