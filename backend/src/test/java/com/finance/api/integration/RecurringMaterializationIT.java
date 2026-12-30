package com.finance.api.integration;

import static org.assertj.core.api.Assertions.assertThat;

import com.finance.api.recurring.RecurringMaterializationService;
import com.finance.api.recurring.RecurringTransaction;
import com.finance.api.recurring.RecurringTransactionRepository;
import com.finance.api.support.PostgresIntegrationTest;
import com.finance.api.transaction.Transaction;
import com.finance.api.transaction.TransactionRepository;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Comparator;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

/** Recorrências: geração idempotente, ajuste de fim de mês e parcelamento. */
class RecurringMaterializationIT extends PostgresIntegrationTest {

    private static final LocalDate FROM = LocalDate.of(2026, 1, 1);
    private static final LocalDate TO = LocalDate.of(2026, 3, 31);

    @Autowired
    RecurringTransactionRepository rules;

    @Autowired
    TransactionRepository transactions;

    @Autowired
    RecurringMaterializationService service;

    @Test
    void runningTwiceForTheSameRangeDoesNotDuplicateOccurrences() {
        RecurringTransaction rule = rule(10, null, null);

        service.materializeRange(rule, FROM, TO);
        service.materializeRange(rule, FROM, TO);

        assertThat(occurrences(rule))
                .extracting(Transaction::getDate)
                .containsExactly(LocalDate.of(2026, 1, 10), LocalDate.of(2026, 2, 10), LocalDate.of(2026, 3, 10));
    }

    /** Depois de um rollback (ADR 0026): a versão anterior grava a ocorrência sem competência. */
    @Test
    void occurrenceWithoutCompetenceStillCountsByItsDate() {
        RecurringTransaction rule = rule(10, null, null);
        Transaction legacy = new Transaction();
        legacy.setDate(LocalDate.of(2026, 2, 12));
        legacy.setAmount(rule.getAmount());
        legacy.setCategory(rule.getCategory());
        legacy.setLabel(rule.getLabel());
        legacy.setStatus("done");
        legacy.setRecurring(rule);
        transactions.saveAndFlush(legacy);

        service.materializeRange(rule, FROM, TO);

        assertThat(occurrences(rule))
                .extracting(Transaction::getDate)
                .containsExactly(LocalDate.of(2026, 1, 10), LocalDate.of(2026, 2, 12), LocalDate.of(2026, 3, 10));
    }

    @Test
    void endOfMonthOccurrenceFallingOnWeekendMovesToPreviousBusinessDay() {
        RecurringTransaction rule = rule(31, null, null);

        service.materializeRange(rule, FROM, TO);

        // 31/01/2026 é sábado; fevereiro termina no sábado 28; 31/03/2026 é terça.
        assertThat(occurrences(rule))
                .extracting(Transaction::getDate)
                .containsExactly(LocalDate.of(2026, 1, 30), LocalDate.of(2026, 2, 27), LocalDate.of(2026, 3, 31));
    }

    @Test
    void installmentRuleStopsAtTheLastInstallment() {
        RecurringTransaction rule = rule(10, 2, 3);

        service.materializeRange(rule, FROM, TO);

        assertThat(occurrences(rule))
                .extracting(Transaction::getLabel)
                .containsExactly("Assinatura - Parcela 2/3", "Assinatura - Parcela 3/3");
    }

    private List<Transaction> occurrences(RecurringTransaction rule) {
        flushAndClear();
        return transactions.findAll().stream()
                .filter(t ->
                        t.getRecurring() != null && t.getRecurring().getId().equals(rule.getId()))
                .sorted(Comparator.comparing(Transaction::getDate))
                .toList();
    }

    private RecurringTransaction rule(int day, Integer current, Integer total) {
        RecurringTransaction rule = new RecurringTransaction();
        rule.setLabel("Assinatura");
        rule.setAmount(new BigDecimal("-49.90"));
        rule.setCategory("assinaturas");
        rule.setDayOfMonth(day);
        rule.setStartDate(FROM);
        rule.setCurrentInstallment(current);
        rule.setTotalInstallments(total);
        return rules.saveAndFlush(rule);
    }
}
