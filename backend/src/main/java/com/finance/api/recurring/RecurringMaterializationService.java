package com.finance.api.recurring;

import com.finance.api.config.TimeConfig;
import com.finance.api.monitoring.HealthchecksPinger;
import com.finance.api.transaction.Transaction;
import com.finance.api.transaction.TransactionRepository;
import java.time.Clock;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.temporal.ChronoUnit;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class RecurringMaterializationService {

    static final String HEALTHCHECK = "finance-recorrencias";

    private static final String SCHEDULED = "scheduled";

    private final RecurringTransactionRepository recurringRepository;
    private final TransactionRepository transactionRepository;
    private final Clock clock;
    private final HealthchecksPinger healthchecks;

    public RecurringMaterializationService(
            RecurringTransactionRepository recurringRepository,
            TransactionRepository transactionRepository,
            Clock clock,
            HealthchecksPinger healthchecks) {
        this.recurringRepository = recurringRepository;
        this.transactionRepository = transactionRepository;
        this.clock = clock;
        this.healthchecks = healthchecks;
    }

    // Chamado pelo proxy: sem o @Transactional aqui, a chamada interna a
    // materializeDaily() não abriria transação.
    @EventListener(ApplicationReadyEvent.class)
    @Transactional
    public void materializeOnStartup() {
        materializeDaily();
    }

    // Avisa o Healthchecks.io depois do commit (ADR 0023).
    @Scheduled(cron = "0 5 0 * * *", zone = TimeConfig.ZONE_ID)
    @Transactional
    public void materializeDaily() {
        healthchecks.run(HEALTHCHECK, () -> {
            LocalDate from = LocalDate.now(clock);
            LocalDate to = from.plusDays(90);
            recurringRepository.findByActiveTrue().forEach(rule -> materializeRange(rule, from, to));
        });
    }

    /**
     * Refaz os agendados de hoje em diante depois que a regra mudou. O que o
     * dono editou à mão fica como está; regra pausada não deixa nenhum, e regra
     * encerrada não deixa nenhum depois do fim nem além da última parcela.
     */
    @Transactional
    public void refreshFuture(RecurringTransaction rule) {
        LocalDate from = LocalDate.now(clock);
        if (!rule.isActive()) {
            transactionRepository.deleteByRecurring_IdAndStatusAndDateGreaterThanEqual(rule.getId(), SCHEDULED, from);
            return;
        }
        transactionRepository.deleteByRecurring_IdAndStatusAndRecurringCustomizedFalseAndDateGreaterThanEqual(
                rule.getId(), SCHEDULED, from);
        if (rule.getEndDate() != null) {
            LocalDate afterEnd = rule.getEndDate().plusDays(1);
            transactionRepository.deleteByRecurring_IdAndStatusAndDateGreaterThanEqual(
                    rule.getId(), SCHEDULED, afterEnd.isAfter(from) ? afterEnd : from);
        }
        removeBeyondLastInstallment(rule, from);
        materializeRange(rule, from, from.plusDays(90));
    }

    /** O total de parcelas diminuiu: a parcela editada à mão que ficou de fora também sai. */
    private void removeBeyondLastInstallment(RecurringTransaction rule, LocalDate from) {
        if (rule.getTotalInstallments() == null) return;
        YearMonth first = firstOccurrenceMonth(rule);
        transactionRepository.deleteAll(transactionRepository
                .findByRecurring_IdAndStatusAndRecurringCustomizedTrueAndDateGreaterThanEqual(
                        rule.getId(), SCHEDULED, from)
                .stream()
                .filter(tx -> installmentNumber(rule, first, competenceOf(tx)) > rule.getTotalInstallments())
                .toList());
    }

    private static YearMonth competenceOf(Transaction tx) {
        return tx.getRecurringCompetence() == null
                ? YearMonth.from(tx.getDate())
                : YearMonth.parse(tx.getRecurringCompetence());
    }

    /**
     * O dia da regra mudou: a ocorrência ajustada só em outro campo (o valor das
     * férias, por exemplo) acompanha o dia novo. A que o dono mudou de data fica.
     */
    @Transactional
    public void followNewDay(RecurringTransaction rule, int previousDay) {
        if (rule.getDayOfMonth() == previousDay) return;
        LocalDate today = LocalDate.now(clock);
        transactionRepository
                .findByRecurring_IdAndStatusAndRecurringCustomizedTrueAndDateGreaterThanEqual(
                        rule.getId(), SCHEDULED, today)
                .stream()
                .filter(tx -> tx.getRecurringCompetence() != null)
                .forEach(tx -> {
                    YearMonth month = YearMonth.parse(tx.getRecurringCompetence());
                    LocalDate date = occurrenceDate(month, rule.getDayOfMonth());
                    if (tx.getDate().equals(occurrenceDate(month, previousDay)) && !date.isBefore(today)) {
                        tx.setDate(date);
                    }
                });
    }

    /**
     * Gera uma ocorrência por mês da regra no intervalo. O mês (competência) é a
     * identidade dela: se já tem lançamento, mesmo movido de data, ou foi
     * excluído pelo dono, não gera outro (ADR 0025).
     */
    public void materializeRange(RecurringTransaction rule, LocalDate from, LocalDate to) {
        LocalDate effectiveFrom = from.isBefore(rule.getStartDate()) ? rule.getStartDate() : from;
        LocalDate effectiveTo = rule.getEndDate() != null && rule.getEndDate().isBefore(to) ? rule.getEndDate() : to;
        if (effectiveFrom.isAfter(effectiveTo)) return;

        YearMonth month = YearMonth.from(effectiveFrom);
        YearMonth endMonth = YearMonth.from(effectiveTo);
        YearMonth firstOccurrenceMonth = firstOccurrenceMonth(rule);
        while (!month.isAfter(endMonth)) {
            LocalDate date = occurrenceDate(month, rule.getDayOfMonth());
            if (!date.isBefore(effectiveFrom)
                    && !date.isAfter(effectiveTo)
                    && installmentNumber(rule, firstOccurrenceMonth, month) <= effectiveTotalInstallments(rule)
                    && !rule.getSkippedCompetences().contains(month.toString())
                    && !transactionRepository.existsOccurrence(
                            rule, month.toString(), month.atDay(1), month.atEndOfMonth())) {
                Transaction tx = new Transaction();
                tx.setDate(date);
                tx.setAmount(rule.getAmount());
                tx.setCategory(rule.getCategory());
                tx.setLabel(labelFor(rule, firstOccurrenceMonth, month));
                tx.setStatus(SCHEDULED);
                tx.setCard(rule.getCard());
                tx.setRecurring(rule);
                tx.setRecurringCompetence(month.toString());
                transactionRepository.save(tx);
            }
            month = month.plusMonths(1);
        }
    }

    private int effectiveTotalInstallments(RecurringTransaction rule) {
        return rule.getTotalInstallments() == null ? Integer.MAX_VALUE : rule.getTotalInstallments();
    }

    private int installmentNumber(RecurringTransaction rule, YearMonth firstOccurrenceMonth, YearMonth month) {
        if (rule.getCurrentInstallment() == null) {
            return 1;
        }
        long offset = ChronoUnit.MONTHS.between(firstOccurrenceMonth, month);
        return rule.getCurrentInstallment() + (int) offset;
    }

    private String labelFor(RecurringTransaction rule, YearMonth firstOccurrenceMonth, YearMonth month) {
        if (rule.getCurrentInstallment() == null || rule.getTotalInstallments() == null) {
            return rule.getLabel();
        }
        return rule.getLabel() + " - Parcela "
                + installmentNumber(rule, firstOccurrenceMonth, month)
                + "/" + rule.getTotalInstallments();
    }

    private YearMonth firstOccurrenceMonth(RecurringTransaction rule) {
        YearMonth month = YearMonth.from(rule.getStartDate());
        LocalDate date = occurrenceDate(month, rule.getDayOfMonth());
        return date.isBefore(rule.getStartDate()) ? month.plusMonths(1) : month;
    }

    private LocalDate occurrenceDate(YearMonth month, int dayOfMonth) {
        LocalDate date = month.atDay(Math.min(dayOfMonth, month.lengthOfMonth()));
        if (dayOfMonth < 28) {
            return date;
        }
        while (date.getDayOfWeek() == DayOfWeek.SATURDAY || date.getDayOfWeek() == DayOfWeek.SUNDAY) {
            date = date.minusDays(1);
        }
        return date;
    }
}
