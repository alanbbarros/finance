package com.finance.api.config;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

import com.finance.api.debt.PayrollDebtService;
import com.finance.api.recurring.RecurringMaterializationService;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;

class StartupJobsTest {

    private final RecurringMaterializationService recurring = mock(RecurringMaterializationService.class);
    private final PayrollDebtService payroll = mock(PayrollDebtService.class);
    private final StartupJobs jobs = new StartupJobs(recurring, payroll);

    @Test
    void aFailingJobNeitherStopsTheAppNorTheNextJob() {
        doThrow(new DataIntegrityViolationException("duplicado"))
                .when(recurring)
                .materializeDaily();
        doThrow(new IllegalStateException("banco fora")).when(payroll).settleDueInstallments();

        assertThatCode(jobs::catchUp).doesNotThrowAnyException();

        verify(recurring).materializeDaily();
        verify(payroll).settleDueInstallments();
    }
}
