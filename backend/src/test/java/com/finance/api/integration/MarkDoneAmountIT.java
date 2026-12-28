package com.finance.api.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.oidcLogin;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.finance.api.support.PostgresIntegrationTest;
import com.finance.api.transaction.Transaction;
import com.finance.api.transaction.TransactionRepository;
import java.math.BigDecimal;
import java.time.LocalDate;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** "Recebi/paguei outro valor": {@code POST /transactions/{id}/mark-done} com o valor real. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK)
@AutoConfigureMockMvc
class MarkDoneAmountIT extends PostgresIntegrationTest {

    @Autowired
    MockMvc mvc;

    @Autowired
    TransactionRepository transactions;

    @Test
    void savesTheAmountActuallyReceivedAndMarksAsDone() throws Exception {
        Transaction salary = scheduled("3000.00");

        markDone(salary, "{\"amount\": 2875.40}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.amount").value(2875.40))
                .andExpect(jsonPath("$.status").value("done"));

        assertStored(salary, "done", "2875.40");
    }

    @Test
    void withoutAmountKeepsTheExpectedOne() throws Exception {
        Transaction noBody = scheduled("3000.00");
        Transaction emptyBody = scheduled("-99.90");

        mvc.perform(authenticated(noBody)).andExpect(status().isOk());
        markDone(emptyBody, "{}").andExpect(status().isOk());

        assertStored(noBody, "done", "3000.00");
        assertStored(emptyBody, "done", "-99.90");
    }

    @ParameterizedTest
    @ValueSource(strings = {"0", "-2875.40", "10.001"})
    void rejectsZeroOppositeSignAndFractionsOfACent(String amount) throws Exception {
        Transaction salary = scheduled("3000.00");

        markDone(salary, "{\"amount\": " + amount + "}").andExpect(status().isBadRequest());

        assertStored(salary, "scheduled", "3000.00");
    }

    private ResultActions markDone(Transaction tx, String json) throws Exception {
        return mvc.perform(
                authenticated(tx).contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private MockHttpServletRequestBuilder authenticated(Transaction tx) {
        return post("/api/transactions/{id}/mark-done", tx.getId())
                .with(oidcLogin().idToken(token -> token.claim("email", "owner@example.test")))
                .with(csrf());
    }

    private void assertStored(Transaction tx, String status, String amount) {
        flushAndClear();
        Transaction stored = transactions.findById(tx.getId()).orElseThrow();
        assertThat(stored.getStatus()).isEqualTo(status);
        assertThat(stored.getAmount()).isEqualByComparingTo(amount);
    }

    private Transaction scheduled(String amount) {
        Transaction tx = new Transaction();
        tx.setDate(LocalDate.of(2026, 6, 15));
        tx.setAmount(new BigDecimal(amount));
        tx.setCategory("salary");
        tx.setLabel("Lançamento de teste");
        tx.setStatus("scheduled");
        return transactions.saveAndFlush(tx);
    }
}
