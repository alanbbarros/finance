package com.finance.api.debt;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.finance.api.monitoring.HealthchecksPinger;
import com.finance.api.support.TestClocks;
import com.finance.api.support.TestHealthchecks;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;

class PayrollDebtServiceTest {

    private final DebtRepository debtRepository = mock(DebtRepository.class);
    private final HealthchecksPinger healthchecks = TestHealthchecks.mockPinger();
    private final PayrollDebtService service =
            new PayrollDebtService(debtRepository, TestClocks.saoPaulo("2026-06-15T12:00"), healthchecks);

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

    @Test
    void dailyRunAt2359DoesNotSettleTomorrowsInstallment() {
        // 29/06 às 23h59 em Brasília (em UTC já é 30/06): a parcela de 30/06 espera.
        PayrollDebtService lateNight =
                new PayrollDebtService(debtRepository, TestClocks.saoPaulo("2026-06-29T23:59"), healthchecks);
        Debt debt = payrollDebt();
        when(debtRepository.findByPayrollDeductedTrue()).thenReturn(List.of(debt));

        lateNight.settleDueInstallments();

        assertThat(debt.getInstallments().get(0).getStatus()).isEqualTo("paid");
        assertThat(debt.getInstallments().get(1).getStatus()).isEqualTo("pending");
    }

    @Test
    void dailyRunAt0001SettlesTheInstallmentDueToday() {
        PayrollDebtService justAfterMidnight =
                new PayrollDebtService(debtRepository, TestClocks.saoPaulo("2026-06-30T00:01"), healthchecks);
        Debt debt = payrollDebt();
        when(debtRepository.findByPayrollDeductedTrue()).thenReturn(List.of(debt));

        justAfterMidnight.settleDueInstallments();

        assertThat(debt.getInstallments().get(1).getStatus()).isEqualTo("paid");
        assertThat(debt.getInstallments().get(2).getStatus()).isEqualTo("pending");
    }

    @Test
    void dailyRunReportsToItsHealthcheck() {
        when(debtRepository.findByPayrollDeductedTrue()).thenReturn(List.of());

        service.settleDueInstallments();

        verify(healthchecks).run(eq("finance-consignado"), any());
        verify(debtRepository).findByPayrollDeductedTrue();
    }
}
