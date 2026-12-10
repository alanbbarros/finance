package com.finance.api.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.oidcLogin;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.finance.api.card.Card;
import com.finance.api.card.CardBillingService;
import com.finance.api.card.CardInstallment;
import com.finance.api.card.CardRepository;
import com.finance.api.support.PostgresIntegrationTest;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

/** A data da compra enviada no corpo de {@code POST /cards/{id}/purchases} decide a fatura. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK)
@AutoConfigureMockMvc
class CardPurchaseDateIT extends PostgresIntegrationTest {

    @Autowired
    MockMvc mvc;

    @Autowired
    CardRepository cards;

    @Autowired
    CardBillingService billing;

    @Autowired
    Clock clock;

    @Test
    void datedPurchaseFromTheJsonBodyLandsInTheInvoiceOfThatDate() throws Exception {
        Card card = card();

        postPurchase(card, """
                        {"label": "Notebook", "total": 900.00, "installments": 3, "date": "2026-05-20"}
                        """).andExpect(status().isOk());
        flushAndClear();

        CardInstallment installment = reloaded(card);
        assertThat(installment.getFirstCloseDate()).isEqualTo(LocalDate.of(2026, 6, 8));
        assertThat(installment.getInstallmentCount()).isEqualTo(3);
        assertThat(installment.getMonthly()).isEqualByComparingTo("300.00");
    }

    @Test
    void purchaseWithoutDateKeepsUsingToday() throws Exception {
        Card card = card();

        postPurchase(card, """
                        {"label": "Fone", "total": 60.00, "installments": 2}
                        """).andExpect(status().isOk());
        flushAndClear();

        LocalDate expected = billing.currentCycle(card, LocalDate.now(clock)).closeDate();
        assertThat(reloaded(card).getFirstCloseDate()).isEqualTo(expected);
    }

    @Test
    void datedPurchaseInAPaidInvoiceAnswers400() throws Exception {
        Card card = card();
        card.getPaidInvoices().put(LocalDate.of(2026, 6, 8), new BigDecimal("0.00"));
        cards.saveAndFlush(card);

        postPurchase(card, """
                        {"label": "Mercado", "total": 120.00, "installments": 1, "date": "2026-06-01"}
                        """)
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("A compra cairia numa fatura já fechada e registrada."));
    }

    private ResultActions postPurchase(Card card, String json) throws Exception {
        return mvc.perform(post("/api/cards/{id}/purchases", card.getId())
                .with(oidcLogin().idToken(token -> token.claim("email", "owner@example.test")))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(json));
    }

    private CardInstallment reloaded(Card card) {
        return cards.findById(card.getId()).orElseThrow().getInstallments().stream()
                .findFirst()
                .orElseThrow();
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
