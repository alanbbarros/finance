package com.finance.api.integration;

import static org.assertj.core.api.Assertions.assertThat;

import com.finance.api.support.PostgresIntegrationTest;
import com.finance.api.transaction.Transaction;
import com.finance.api.transaction.TransactionRepository;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

/** A lista vem por data e, no mesmo dia, na ordem de cadastro. */
class TransactionOrderIT extends PostgresIntegrationTest {

    private static final LocalDate DAY = LocalDate.of(2026, 6, 10);
    private static final Instant MORNING = Instant.parse("2026-06-10T12:00:00Z");

    @Autowired
    TransactionRepository transactions;

    @Test
    void sameDayFollowsTheOrderOfCreation() {
        // Gravados fora de ordem: nem o id nem a ordem de escrita decidem.
        for (int n : new int[] {3, 1, 5, 2, 4}) save(DAY, MORNING.plusSeconds(n), "Compra " + n);
        save(DAY.minusDays(1), MORNING.plusSeconds(9), "Véspera cadastrada depois");
        flushAndClear();

        assertThat(transactions.findAllBy(TransactionRepository.DEFAULT_SORT))
                .extracting(Transaction::getLabel)
                .containsExactly(
                        "Véspera cadastrada depois", "Compra 1", "Compra 2", "Compra 3", "Compra 4", "Compra 5");
    }

    private void save(LocalDate date, Instant createdAt, String label) {
        Transaction tx = new Transaction();
        tx.setDate(date);
        tx.setCreatedAt(createdAt);
        tx.setAmount(new BigDecimal("-10.00"));
        tx.setCategory("mercado");
        tx.setLabel(label);
        tx.setStatus("done");
        transactions.saveAndFlush(tx);
    }
}
