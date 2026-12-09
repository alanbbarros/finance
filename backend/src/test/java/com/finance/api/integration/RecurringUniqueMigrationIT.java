package com.finance.api.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.postgresql.PostgreSQLContainer;

/**
 * A V9 cria a constraint {@code UNIQUE (recurring_id, date)} num banco que já
 * pode ter duplicatas. Aqui o banco para na V8, recebe duplicatas de cada tipo
 * e só então migra: confere o que fica, o que sai e o que é só desvinculado.
 */
class RecurringUniqueMigrationIT {

    private static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:17-alpine");

    private static JdbcTemplate jdbc;
    private static final UUID RULE = UUID.randomUUID();

    // Grupo 1 (30/06): agendado + realizado -> fica o realizado, o agendado sai.
    private static final UUID SCHEDULED_DUP = UUID.randomUUID();
    private static final UUID DONE = UUID.randomUUID();
    // Grupo 2 (30/07): dois realizados -> fica um, o outro é só desvinculado.
    private static final UUID DONE_A = UUID.fromString("00000000-0000-0000-0000-00000000000a");
    private static final UUID DONE_B = UUID.fromString("00000000-0000-0000-0000-00000000000b");
    // Grupo 3 (30/08): dois agendados, um referenciado por parcela de dívida.
    private static final UUID SCHEDULED_FREE = UUID.fromString("00000000-0000-0000-0000-000000000001");
    private static final UUID SCHEDULED_REFERENCED = UUID.fromString("00000000-0000-0000-0000-000000000002");
    // Grupo 4 (30/09): idem, mas referenciado por item de acerto mensal.
    private static final UUID SETTLEMENT_FREE = UUID.fromString("00000000-0000-0000-0000-000000000003");
    private static final UUID SETTLEMENT_REFERENCED = UUID.fromString("00000000-0000-0000-0000-000000000004");

    @BeforeAll
    static void migrateWithDuplicates() {
        POSTGRES.start();
        var dataSource =
                new DriverManagerDataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
        jdbc = new JdbcTemplate(dataSource);

        flyway(dataSource, "8").migrate();
        jdbc.update(
                "insert into recurring_transactions (id, label, amount, category, day_of_month, start_date)"
                        + " values (?, 'Aluguel', -1000, 'Moradia', 30, '2026-01-01')",
                RULE);
        insert(SCHEDULED_DUP, "2026-06-30", "scheduled");
        insert(DONE, "2026-06-30", "done");
        insert(DONE_A, "2026-07-30", "done");
        insert(DONE_B, "2026-07-30", "done");
        insert(SCHEDULED_FREE, "2026-08-30", "scheduled");
        insert(SCHEDULED_REFERENCED, "2026-08-30", "scheduled");
        UUID debt = UUID.randomUUID();
        jdbc.update(
                "insert into debts (id, label, creditor, total_amount, total_installments, monthly_amount,"
                        + " next_due_date, category, original_amount)"
                        + " values (?, 'Divida', 'Banco', 10, 1, 10, '2026-08-30', 'Outros', 10)",
                debt);
        jdbc.update(
                "insert into debt_installments (id, debt_id, sequence_no, due_date, planned_amount, transaction_id)"
                        + " values (?, ?, 1, '2026-08-30', 10, ?)",
                UUID.randomUUID(),
                debt,
                SCHEDULED_REFERENCED);
        insert(SETTLEMENT_FREE, "2026-09-30", "scheduled");
        insert(SETTLEMENT_REFERENCED, "2026-09-30", "scheduled");
        UUID settlement = UUID.randomUUID();
        jdbc.update(
                "insert into settlements (id, month_key, settled_on, total_amount) values (?, '2026-09', '2026-09-30', 10)",
                settlement);
        jdbc.update(
                "insert into settlement_items (id, settlement_id, kind, label, amount, transaction_id)"
                        + " values (?, ?, 'purchase', 'Compra', 10, ?)",
                UUID.randomUUID(),
                settlement,
                SETTLEMENT_REFERENCED);

        flyway(dataSource, "9").migrate();
    }

    @AfterAll
    static void stop() {
        POSTGRES.stop();
    }

    @Test
    void keepsTheRealizedOccurrenceAndDropsTheRepeatedForecast() {
        assertThat(exists(DONE)).isTrue();
        assertThat(recurringOf(DONE)).isEqualTo(RULE);
        assertThat(exists(SCHEDULED_DUP)).isFalse();
    }

    @Test
    void neverDeletesRealizedTransactions() {
        assertThat(recurringOf(DONE_A)).isEqualTo(RULE);
        assertThat(exists(DONE_B)).isTrue();
        assertThat(recurringOf(DONE_B)).isNull();
    }

    @Test
    void keepsTheReferencedForecastAndDropsTheFreeOne() {
        assertThat(recurringOf(SCHEDULED_REFERENCED)).isEqualTo(RULE);
        assertThat(exists(SCHEDULED_FREE)).isFalse();
    }

    @Test
    void keepsTheForecastReferencedBySettlement() {
        assertThat(recurringOf(SETTLEMENT_REFERENCED)).isEqualTo(RULE);
        assertThat(exists(SETTLEMENT_FREE)).isFalse();
    }

    @Test
    void rejectsANewDuplicate() {
        assertThatThrownBy(() -> insert(UUID.randomUUID(), "2026-06-30", "scheduled"))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    private static Flyway flyway(DriverManagerDataSource dataSource, String target) {
        return Flyway.configure().dataSource(dataSource).target(target).load();
    }

    private static void insert(UUID id, String date, String status) {
        jdbc.update(
                "insert into transactions (id, date, amount, category, label, status, recurring_id)"
                        + " values (?, ?::date, -1000, 'Moradia', 'Aluguel', ?, ?)",
                id,
                date,
                status,
                RULE);
    }

    private static boolean exists(UUID id) {
        return jdbc.queryForObject("select count(*) from transactions where id = ?", Integer.class, id) == 1;
    }

    private static UUID recurringOf(UUID id) {
        return jdbc.queryForObject("select recurring_id from transactions where id = ?", UUID.class, id);
    }
}
