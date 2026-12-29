package com.finance.api.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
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
 * A V11 dá uma competência a cada ocorrência que já existe. O banco para na
 * V10 com os rastros da falha antiga (ocorrência movida e recriada) e migra:
 * nada some, e cada mês fica com uma dona só.
 */
class RecurringCompetenceMigrationIT {

    private static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:17-alpine");
    private static final UUID RULE = UUID.randomUUID();

    private static final UUID UNTOUCHED = UUID.randomUUID();
    // Julho: movida do dia 10 para o 12 e recriada pela rotina no dia 10.
    private static final UUID MOVED = UUID.randomUUID();
    private static final UUID RECREATED = UUID.randomUUID();
    private static final UUID OTHER_AMOUNT = UUID.randomUUID();
    private static final UUID ONE_OFF = UUID.randomUUID();

    private static JdbcTemplate jdbc;

    @BeforeAll
    static void migrate() {
        POSTGRES.start();
        var dataSource =
                new DriverManagerDataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
        jdbc = new JdbcTemplate(dataSource);
        Flyway.configure().dataSource(dataSource).target("10").load().migrate();
        jdbc.update(
                "insert into recurring_transactions (id, label, amount, category, day_of_month, start_date)"
                        + " values (?, 'Internet', -100, 'contas', 10, '2026-01-01')",
                RULE);
        insert(UNTOUCHED, "2026-06-10", -100, RULE);
        insert(MOVED, "2026-07-12", -100, RULE);
        insert(RECREATED, "2026-07-10", -100, RULE);
        insert(OTHER_AMOUNT, "2026-08-10", -130, RULE);
        insert(ONE_OFF, "2026-06-10", -50, null);
        Flyway.configure().dataSource(dataSource).target("11").load().migrate();
    }

    @AfterAll
    static void stop() {
        POSTGRES.stop();
    }

    @Test
    void keepsEveryTransaction() {
        assertThat(jdbc.queryForObject("select count(*) from transactions", Integer.class))
                .isEqualTo(5);
    }

    @Test
    void theOccurrenceClosestToTheRuleOwnsTheMonth() {
        assertThat(competenceOf(UNTOUCHED)).isEqualTo("2026-06");
        assertThat(competenceOf(RECREATED)).isEqualTo("2026-07");
        assertThat(competenceOf(MOVED)).isNull();
        assertThat(competenceOf(ONE_OFF)).isNull();
    }

    @Test
    void marksAsCustomizedWhatDiffersFromTheRule() {
        assertThat(customized(UNTOUCHED)).isFalse();
        assertThat(customized(RECREATED)).isFalse();
        assertThat(customized(ONE_OFF)).isFalse();
        assertThat(customized(MOVED)).isTrue();
        assertThat(customized(OTHER_AMOUNT)).isTrue();
    }

    @Test
    void allowsOnePerMonthAndStillAcceptsWritesFromThePreviousVersion() {
        assertThatThrownBy(() -> jdbc.update(
                        "insert into transactions (id, date, amount, category, label, status, recurring_id,"
                                + " recurring_competence)"
                                + " values (?, '2026-06-20', -100, 'contas', 'Internet', 'scheduled', ?, '2026-06')",
                        UUID.randomUUID(),
                        RULE))
                .isInstanceOf(DataIntegrityViolationException.class);

        UUID fromPreviousVersion = UUID.randomUUID();
        assertThatCode(() -> insert(fromPreviousVersion, "2026-09-10", -100, RULE))
                .doesNotThrowAnyException();
        jdbc.update("delete from transactions where id = ?", fromPreviousVersion);
    }

    /** As colunas que a versão anterior do app grava, sem as da V11. */
    private static void insert(UUID id, String date, int amount, UUID rule) {
        jdbc.update(
                "insert into transactions (id, date, amount, category, label, status, recurring_id)"
                        + " values (?, ?::date, ?, 'contas', 'Internet', 'scheduled', ?)",
                id,
                date,
                amount,
                rule);
    }

    private static String competenceOf(UUID id) {
        return jdbc.queryForObject("select recurring_competence from transactions where id = ?", String.class, id);
    }

    private static boolean customized(UUID id) {
        return jdbc.queryForObject("select recurring_customized from transactions where id = ?", Boolean.class, id);
    }
}
