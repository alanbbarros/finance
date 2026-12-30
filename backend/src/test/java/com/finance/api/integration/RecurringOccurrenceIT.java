package com.finance.api.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.oidcLogin;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.finance.api.card.Card;
import com.finance.api.card.CardRepository;
import com.finance.api.recurring.RecurringMaterializationService;
import com.finance.api.recurring.RecurringTransaction;
import com.finance.api.recurring.RecurringTransactionRepository;
import com.finance.api.support.PostgresIntegrationTest;
import com.finance.api.transaction.Transaction;
import com.finance.api.transaction.TransactionRepository;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.Comparator;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * O que o dono faz com uma ocorrência (excluir, mover, ajustar, pagar antes)
 * sobrevive à rotina diária e à edição da regra (ADR 0025).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK)
@AutoConfigureMockMvc
class RecurringOccurrenceIT extends PostgresIntegrationTest {

    @Autowired
    MockMvc mvc;

    @Autowired
    RecurringTransactionRepository rules;

    @Autowired
    TransactionRepository transactions;

    @Autowired
    RecurringMaterializationService service;

    @Autowired
    CardRepository cards;

    @Autowired
    Clock clock;

    private LocalDate today;
    private YearMonth nextMonth;
    private RecurringTransaction rule;

    @BeforeEach
    void ruleWithGeneratedOccurrences() {
        today = LocalDate.now(clock);
        nextMonth = YearMonth.from(today).plusMonths(1);
        rule = rule(null);
    }

    @Test
    void deletedOccurrenceDoesNotComeBack() throws Exception {
        perform(delete("/api/transactions/{id}", occurrence(nextMonth).getId())).andExpect(status().isNoContent());

        service.materializeDaily();
        editRule("-120.00", 10, true);

        assertThat(occurrencesOf(nextMonth)).isEmpty();
        assertThat(occurrencesOf(nextMonth.plusMonths(1))).hasSize(1);
    }

    @Test
    void movedOccurrenceIsNotDuplicated() throws Exception {
        Transaction moved = occurrence(nextMonth);
        update(moved, nextMonth.atDay(12), "-100.00", "scheduled").andExpect(status().isOk());

        service.materializeDaily();

        assertThat(occurrencesOf(nextMonth)).extracting(Transaction::getDate).containsExactly(nextMonth.atDay(12));
    }

    @Test
    void occurrenceMovedToAnotherMonthLeavesBothMonthsRight() throws Exception {
        update(occurrence(nextMonth), nextMonth.plusMonths(1).atDay(10), "-100.00", "scheduled")
                .andExpect(status().isOk());

        service.materializeDaily();

        // A do mês que vem mudou de data, mas continua sendo a do mês que vem.
        assertThat(occurrencesOf(nextMonth)).hasSize(1);
        assertThat(occurrencesOf(nextMonth.plusMonths(1))).hasSize(1);
    }

    @Test
    void editingTheRuleKeepsTheAdjustedOccurrenceAndUpdatesTheOthers() throws Exception {
        update(occurrence(nextMonth), nextMonth.atDay(10), "-135.50", "scheduled")
                .andExpect(status().isOk());

        editRule("-110.00", 10, true);

        assertThat(occurrence(nextMonth).getAmount()).isEqualByComparingTo("-135.50");
        assertThat(occurrence(nextMonth.plusMonths(1)).getAmount()).isEqualByComparingTo("-110.00");
    }

    /** Mês de férias: só o valor é diferente, então o dia novo da regra vale para ele também. */
    @Test
    void changingTheDayMovesTheMonthThatOnlyHasAnotherAmount() throws Exception {
        YearMonth moved = nextMonth.plusMonths(1);
        update(occurrence(nextMonth), nextMonth.atDay(10), "-135.50", "scheduled")
                .andExpect(status().isOk());
        update(occurrence(moved), moved.atDay(12), "-100.00", "scheduled").andExpect(status().isOk());

        editRule("-100.00", 20, true);

        assertThat(occurrence(nextMonth).getDate()).isEqualTo(nextMonth.atDay(20));
        assertThat(occurrence(nextMonth).getAmount()).isEqualByComparingTo("-135.50");
        assertThat(occurrence(moved).getDate()).isEqualTo(moved.atDay(12));
    }

    @Test
    void changingTheDayDoesNotChargeAMonthAlreadyPaid() throws Exception {
        markDone(occurrence(nextMonth)).andExpect(status().isOk());

        editRule("-100.00", 20, true);

        assertThat(occurrencesOf(nextMonth)).hasSize(1);
        assertThat(occurrence(nextMonth).getStatus()).isEqualTo("done");
        assertThat(occurrence(nextMonth.plusMonths(1)).getDate())
                .isEqualTo(nextMonth.plusMonths(1).atDay(20));
    }

    @Test
    void pausingTheRuleRemovesEveryFutureOccurrence() throws Exception {
        update(occurrence(nextMonth), nextMonth.atDay(12), "-100.00", "scheduled")
                .andExpect(status().isOk());

        editRule("-100.00", 10, false);

        assertThat(all()).isEmpty();
    }

    /** Parcela 3 ajustada à mão; a compra passou de 3x para 2x. */
    @Test
    void reducingTheInstallmentsRemovesTheAdjustedOnesLeftOut() throws Exception {
        rule = rule(null, 1, 3);
        YearMonth second = nextMonth.plusMonths(1);
        YearMonth third = nextMonth.plusMonths(2);
        // A terceira parcela pode cair fora da janela de 90 dias da rotina.
        service.materializeRange(rule, today, third.atEndOfMonth());
        update(occurrence(second), second.atDay(12), "-90.00", "scheduled").andExpect(status().isOk());
        // Movida para o mês da segunda: o que vale é a competência, não a data.
        update(occurrence(third), second.atDay(25), "-80.00", "scheduled").andExpect(status().isOk());

        editInstallments(1, 2);

        assertThat(occurrencesOf(third)).isEmpty();
        assertThat(occurrence(second).getAmount()).isEqualByComparingTo("-90.00");
        assertThat(all()).hasSize(2);
    }

    @Test
    void payingBeforeTheDueDateMovesTheMoneyToday() throws Exception {
        markDone(occurrence(nextMonth))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.date").value(today.toString()));

        service.materializeDaily();

        assertThat(occurrencesOf(nextMonth)).hasSize(1);
    }

    @Test
    void confirmingACardPurchaseKeepsItsDateBecauseItDecidesTheInvoice() throws Exception {
        rule = rule(card());
        Transaction purchase = occurrence(nextMonth);

        markDone(purchase)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.date").value(nextMonth.atDay(10).toString()));
    }

    @Test
    void refusesAccountEntryDoneInTheFuture() throws Exception {
        update(occurrence(nextMonth), nextMonth.atDay(10), "-100.00", "done")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("data futura")));
        perform(post("/api/transactions"), body(today.plusDays(1), "-10.00", "done"))
                .andExpect(status().isBadRequest());
        perform(post("/api/transactions"), body(today, "-10.00", "done")).andExpect(status().isCreated());
    }

    private void editRule(String amount, int day, boolean active) throws Exception {
        flushAndClear();
        perform(put("/api/recurring-transactions/{id}", rule.getId()), """
                {"label": "Internet", "amount": %s, "category": "contas", "dayOfMonth": %d,
                 "startDate": "%s", "active": %s}
                """.formatted(
                                amount, day, rule.getStartDate(), active))
                .andExpect(status().isOk());
    }

    private void editInstallments(int current, int total) throws Exception {
        flushAndClear();
        perform(put("/api/recurring-transactions/{id}", rule.getId()), """
                {"label": "Internet", "amount": -100.00, "category": "contas", "dayOfMonth": 10,
                 "startDate": "%s", "currentInstallment": %d, "totalInstallments": %d, "active": true}
                """.formatted(
                                rule.getStartDate(), current, total))
                .andExpect(status().isOk());
    }

    private ResultActions update(Transaction tx, LocalDate date, String amount, String status) throws Exception {
        return perform(put("/api/transactions/{id}", tx.getId()), body(date, amount, status));
    }

    private ResultActions markDone(Transaction tx) throws Exception {
        return perform(post("/api/transactions/{id}/mark-done", tx.getId()));
    }

    private static String body(LocalDate date, String amount, String status) {
        return """
                {"date": "%s", "amount": %s, "category": "contas", "label": "Internet", "status": "%s"}
                """.formatted(date, amount, status);
    }

    private ResultActions perform(MockHttpServletRequestBuilder request, String json) throws Exception {
        return perform(request.contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private ResultActions perform(MockHttpServletRequestBuilder request) throws Exception {
        return mvc.perform(request.with(oidcLogin().idToken(token -> token.claim("email", "owner@example.test")))
                .with(csrf()));
    }

    private Transaction occurrence(YearMonth competence) {
        List<Transaction> found = occurrencesOf(competence);
        assertThat(found).hasSize(1);
        return found.get(0);
    }

    private List<Transaction> occurrencesOf(YearMonth competence) {
        return all().stream()
                .filter(t -> competence.toString().equals(t.getRecurringCompetence()))
                .toList();
    }

    private List<Transaction> all() {
        flushAndClear();
        return transactions.findAll().stream()
                .filter(t ->
                        t.getRecurring() != null && t.getRecurring().getId().equals(rule.getId()))
                .sorted(Comparator.comparing(Transaction::getDate))
                .toList();
    }

    private RecurringTransaction rule(Card card) {
        return rule(card, null, null);
    }

    private RecurringTransaction rule(Card card, Integer currentInstallment, Integer totalInstallments) {
        RecurringTransaction created = new RecurringTransaction();
        created.setLabel("Internet");
        created.setAmount(new BigDecimal("-100.00"));
        created.setCategory("contas");
        created.setDayOfMonth(10);
        // Começa no mês que vem: nenhum teste depende do dia em que roda.
        created.setStartDate(nextMonth.atDay(1));
        created.setCard(card);
        created.setCurrentInstallment(currentInstallment);
        created.setTotalInstallments(totalInstallments);
        rules.saveAndFlush(created);
        service.refreshFuture(created);
        return created;
    }

    private Card card() {
        Card card = new Card();
        card.setName("Cartão Teste");
        card.setColor("#8a05be");
        card.setLast4("0000");
        card.setCloseDay(8);
        card.setInvoiceDue(16);
        return cards.saveAndFlush(card);
    }
}
