package com.finance.api.recurring;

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
import com.finance.api.transaction.Transaction;
import com.finance.api.transaction.TransactionRepository;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class RecurringMaterializationServiceTest {

    private final RecurringTransactionRepository recurringRepository = mock(RecurringTransactionRepository.class);
    private final TransactionRepository transactionRepository = mock(TransactionRepository.class);
    private final HealthchecksPinger healthchecks = TestHealthchecks.mockPinger();
    private final RecurringMaterializationService service = new RecurringMaterializationService(
            recurringRepository, transactionRepository, TestClocks.saoPaulo("2026-06-15T12:00"), healthchecks);

    @Test
    void materializeRangeCreatesScheduledTransactionsWithinEffectiveRange() {
        RecurringTransaction rule = rule(10, LocalDate.of(2026, 1, 15), LocalDate.of(2026, 3, 31));
        ArgumentCaptor<Transaction> captor = ArgumentCaptor.forClass(Transaction.class);

        service.materializeRange(rule, LocalDate.of(2026, 1, 1), LocalDate.of(2026, 4, 30));

        verify(transactionRepository, never()).existsOccurrence(eq(rule), eq("2026-01"), any(), any());
        verify(transactionRepository).existsOccurrence(eq(rule), eq("2026-02"), any(), any());
        verify(transactionRepository).existsOccurrence(eq(rule), eq("2026-03"), any(), any());
        verify(transactionRepository, never()).existsOccurrence(eq(rule), eq("2026-04"), any(), any());
        verify(transactionRepository, org.mockito.Mockito.times(2)).save(captor.capture());
        assertThat(captor.getAllValues())
                .extracting(Transaction::getDate)
                .containsExactly(LocalDate.of(2026, 2, 10), LocalDate.of(2026, 3, 10));
        assertThat(captor.getAllValues()).allSatisfy(transaction -> {
            assertThat(transaction.getAmount()).isEqualByComparingTo("-120.50");
            assertThat(transaction.getCategory()).isEqualTo("Moradia");
            assertThat(transaction.getLabel()).isEqualTo("Condominio");
            assertThat(transaction.getStatus()).isEqualTo("scheduled");
            assertThat(transaction.getRecurring()).isSameAs(rule);
        });
        assertThat(captor.getAllValues())
                .extracting(Transaction::getRecurringCompetence)
                .containsExactly("2026-02", "2026-03");
    }

    @Test
    void materializeRangeDoesNotGenerateAMonthTheOwnerSkipped() {
        RecurringTransaction rule = rule(10, LocalDate.of(2026, 1, 1), null);
        rule.getSkippedCompetences().add("2026-02");
        ArgumentCaptor<Transaction> captor = ArgumentCaptor.forClass(Transaction.class);

        service.materializeRange(rule, LocalDate.of(2026, 1, 1), LocalDate.of(2026, 3, 31));

        verify(transactionRepository, org.mockito.Mockito.times(2)).save(captor.capture());
        assertThat(captor.getAllValues())
                .extracting(Transaction::getDate)
                .containsExactly(LocalDate.of(2026, 1, 10), LocalDate.of(2026, 3, 10));
    }

    @Test
    void materializeRangeMovesEndOfMonthWeekendOccurrencesToPreviousBusinessDay() {
        RecurringTransaction rule = rule(31, LocalDate.of(2026, 1, 1), null);
        ArgumentCaptor<Transaction> captor = ArgumentCaptor.forClass(Transaction.class);

        service.materializeRange(rule, LocalDate.of(2026, 1, 1), LocalDate.of(2026, 2, 28));

        verify(transactionRepository, org.mockito.Mockito.times(2)).save(captor.capture());
        assertThat(captor.getAllValues())
                .extracting(Transaction::getDate)
                .containsExactly(LocalDate.of(2026, 1, 30), LocalDate.of(2026, 2, 27));
    }

    @Test
    void materializeRangeDoesNotDuplicateExistingOccurrences() {
        RecurringTransaction rule = rule(15, LocalDate.of(2026, 1, 1), null);
        when(transactionRepository.existsOccurrence(
                        rule, "2026-01", LocalDate.of(2026, 1, 1), LocalDate.of(2026, 1, 31)))
                .thenReturn(true);

        service.materializeRange(rule, LocalDate.of(2026, 1, 1), LocalDate.of(2026, 1, 31));

        verify(transactionRepository, never()).save(any(Transaction.class));
    }

    @Test
    void materializeRangeLabelsInstallmentsFromConfiguredCurrentInstallment() {
        RecurringTransaction rule = rule(15, LocalDate.of(2026, 6, 1), null);
        rule.setCurrentInstallment(7);
        rule.setTotalInstallments(8);
        ArgumentCaptor<Transaction> captor = ArgumentCaptor.forClass(Transaction.class);

        service.materializeRange(rule, LocalDate.of(2026, 6, 1), LocalDate.of(2026, 9, 30));

        verify(transactionRepository, org.mockito.Mockito.times(2)).save(captor.capture());
        assertThat(captor.getAllValues())
                .extracting(Transaction::getLabel)
                .containsExactly("Condominio - Parcela 7/8", "Condominio - Parcela 8/8");
        assertThat(captor.getAllValues())
                .extracting(Transaction::getDate)
                .containsExactly(LocalDate.of(2026, 6, 15), LocalDate.of(2026, 7, 15));
    }

    @Test
    void materializeRangeUsesFirstGeneratedOccurrenceAsCurrentInstallment() {
        RecurringTransaction rule = rule(10, LocalDate.of(2026, 6, 20), null);
        rule.setCurrentInstallment(4);
        rule.setTotalInstallments(5);
        ArgumentCaptor<Transaction> captor = ArgumentCaptor.forClass(Transaction.class);

        service.materializeRange(rule, LocalDate.of(2026, 6, 1), LocalDate.of(2026, 8, 31));

        verify(transactionRepository, org.mockito.Mockito.times(2)).save(captor.capture());
        assertThat(captor.getAllValues())
                .extracting(Transaction::getLabel)
                .containsExactly("Condominio - Parcela 4/5", "Condominio - Parcela 5/5");
        assertThat(captor.getAllValues())
                .extracting(Transaction::getDate)
                .containsExactly(LocalDate.of(2026, 7, 10), LocalDate.of(2026, 8, 10));
    }

    @Test
    void materializeRangeSkipsWhenRuleWindowDoesNotOverlapRequestedRange() {
        RecurringTransaction rule = rule(5, LocalDate.of(2026, 8, 1), null);

        service.materializeRange(rule, LocalDate.of(2026, 6, 1), LocalDate.of(2026, 7, 31));

        verify(transactionRepository, never()).existsOccurrence(eq(rule), any(), any(), any());
        verify(transactionRepository, never()).save(any(Transaction.class));
    }

    @Test
    void dailyRunAt2359StillMaterializesTodaysOccurrence() {
        // 30/06 às 23h59 em Brasília (em UTC já é 01/07): a ocorrência de 30/06 é de hoje.
        firstMaterializedDate("2026-06-30T23:59", LocalDate.of(2026, 6, 30));
    }

    @Test
    void dailyRunAt0001StartsFromTheNewDay() {
        firstMaterializedDate("2026-07-01T00:01", LocalDate.of(2026, 7, 30));
    }

    @Test
    void dailyRunReportsToItsHealthcheck() {
        when(recurringRepository.findByActiveTrue()).thenReturn(java.util.List.of());

        service.materializeDaily();

        verify(healthchecks).run(eq("finance-recorrencias"), any());
        verify(recurringRepository).findByActiveTrue();
    }

    private void firstMaterializedDate(String saoPauloNow, LocalDate expected) {
        RecurringMaterializationService daily = new RecurringMaterializationService(
                recurringRepository, transactionRepository, TestClocks.saoPaulo(saoPauloNow), healthchecks);
        RecurringTransaction rule = rule(30, LocalDate.of(2026, 1, 1), null);
        when(recurringRepository.findByActiveTrue()).thenReturn(java.util.List.of(rule));
        ArgumentCaptor<Transaction> captor = ArgumentCaptor.forClass(Transaction.class);

        daily.materializeDaily();

        verify(transactionRepository, org.mockito.Mockito.atLeastOnce()).save(captor.capture());
        assertThat(captor.getAllValues().get(0).getDate()).isEqualTo(expected);
    }

    private static RecurringTransaction rule(int dayOfMonth, LocalDate startDate, LocalDate endDate) {
        RecurringTransaction rule = new RecurringTransaction();
        rule.setId(UUID.randomUUID());
        rule.setLabel("Condominio");
        rule.setAmount(new BigDecimal("-120.50"));
        rule.setCategory("Moradia");
        rule.setDayOfMonth(dayOfMonth);
        rule.setStartDate(startDate);
        rule.setEndDate(endDate);
        return rule;
    }
}
