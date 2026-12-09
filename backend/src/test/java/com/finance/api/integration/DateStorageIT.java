package com.finance.api.integration;

import static org.assertj.core.api.Assertions.assertThat;

import com.finance.api.support.PostgresIntegrationTest;
import com.finance.api.transaction.Transaction;
import com.finance.api.transaction.TransactionRepository;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.TimeZone;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * Uma data ({@code LocalDate} → coluna {@code date}) é gravada como foi
 * digitada, qualquer que seja o fuso da JVM (ADR 0009). Se o driver
 * convertesse por um timestamp, um lançamento de 30/06 viraria 29/06 ou 01/07.
 */
class DateStorageIT extends PostgresIntegrationTest {

    @Autowired
    TransactionRepository transactions;

    @Autowired
    JdbcTemplate jdbc;

    @Test
    void dateIsStoredWithoutTimeZoneShift() {
        TimeZone original = TimeZone.getDefault();
        try {
            // Fusos nos dois extremos (+14h e -11h): qualquer conversão apareceria.
            for (String zone : new String[] {"Pacific/Kiritimati", "Pacific/Pago_Pago"}) {
                TimeZone.setDefault(TimeZone.getTimeZone(zone));
                Transaction tx = transaction(LocalDate.of(2026, 6, 30));
                transactions.saveAndFlush(tx);

                String stored = jdbc.queryForObject(
                        "select date::text from transactions where id = ?", String.class, tx.getId());
                assertThat(stored).as("fuso da JVM %s", zone).isEqualTo("2026-06-30");

                flushAndClear();
                assertThat(transactions.findById(tx.getId()).orElseThrow().getDate())
                        .isEqualTo(LocalDate.of(2026, 6, 30));
            }
        } finally {
            TimeZone.setDefault(original);
        }
    }

    private static Transaction transaction(LocalDate date) {
        Transaction tx = new Transaction();
        tx.setDate(date);
        tx.setAmount(new BigDecimal("-10.00"));
        tx.setCategory("mercado");
        tx.setLabel("Compra");
        tx.setStatus("done");
        return tx;
    }
}
