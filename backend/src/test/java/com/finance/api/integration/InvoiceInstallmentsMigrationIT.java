package com.finance.api.integration;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.postgresql.PostgreSQLContainer;

/** A V12 separa as parcelas dos pagamentos de fatura que já existem. */
class InvoiceInstallmentsMigrationIT {

    private static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:17-alpine");
    private static final UUID CARD = UUID.randomUUID();

    // Parcelas de 30 nas faturas de junho e julho; em agosto já acabaram.
    private static final UUID FIRST = UUID.randomUUID();
    private static final UUID LAST = UUID.randomUUID();
    private static final UUID AFTER_THE_END = UUID.randomUUID();
    private static final UUID RENAMED_CARD = UUID.randomUUID();
    private static final UUID REGULAR = UUID.randomUUID();

    private static JdbcTemplate jdbc;

    @BeforeAll
    static void migrate() {
        POSTGRES.start();
        var dataSource =
                new DriverManagerDataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
        jdbc = new JdbcTemplate(dataSource);
        Flyway.configure().dataSource(dataSource).target("10").load().migrate();
        jdbc.update(
                "insert into cards (id, name, color, last4, invoice_due, close_day)"
                        + " values (?, 'Azul', '#000', '0000', 16, 8)",
                CARD);
        jdbc.update(
                "insert into card_installments (id, card_id, label, remaining, monthly, first_close_date,"
                        + " installment_count) values (?, ?, 'Notebook', 0, 30, '2026-06-08', 2)",
                UUID.randomUUID(),
                CARD);
        paidInvoice("2026-06-08", 130);
        paidInvoice("2026-07-08", 30);
        paidInvoice("2026-08-08", 200);
        insert(FIRST, "2026-06-12", -130, "Pagamento fatura Azul", "invoice_payment");
        insert(LAST, "2026-07-12", -30, "Pagamento fatura Azul", "invoice_payment");
        insert(AFTER_THE_END, "2026-08-12", -200, "Pagamento fatura Azul", "invoice_payment");
        insert(RENAMED_CARD, "2026-06-12", -130, "Pagamento fatura Antigo", "invoice_payment");
        insert(REGULAR, "2026-06-12", -130, "Mercado", "regular");
        Flyway.configure().dataSource(dataSource).target("12").load().migrate();
    }

    @AfterAll
    static void stop() {
        POSTGRES.stop();
    }

    @Test
    void separatesTheInstallmentsOfEachPaidInvoice() {
        assertThat(installmentsOf(FIRST)).isEqualByComparingTo("30");
        assertThat(installmentsOf(LAST)).isEqualByComparingTo("30");
        assertThat(installmentsOf(AFTER_THE_END)).isEqualByComparingTo("0");
    }

    @Test
    void leavesUnknownWhatItCannotIdentify() {
        assertThat(installmentsOf(RENAMED_CARD)).isNull();
        assertThat(installmentsOf(REGULAR)).isNull();
    }

    private static void paidInvoice(String closeDate, int total) {
        jdbc.update("insert into card_paid_invoices values (?, ?::date, ?)", CARD, closeDate, total);
    }

    private static void insert(UUID id, String date, int amount, String label, String type) {
        jdbc.update(
                "insert into transactions (id, date, amount, category, label, status, type)"
                        + " values (?, ?::date, ?, 'cartao', ?, 'done', ?)",
                id,
                date,
                amount,
                label,
                type);
    }

    private static BigDecimal installmentsOf(UUID id) {
        return jdbc.queryForObject("select invoice_installments from transactions where id = ?", BigDecimal.class, id);
    }
}
