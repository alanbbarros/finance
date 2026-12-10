package com.finance.api.integration;

import static org.assertj.core.api.Assertions.assertThat;

import com.finance.api.auth.SessionCleanupJob;
import com.finance.api.debt.PayrollDebtService;
import com.finance.api.recurring.RecurringMaterializationService;
import com.finance.api.support.FakeHealthchecks;
import com.finance.api.support.PostgresIntegrationTest;
import java.util.List;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * As três rotinas diárias avisam o Healthchecks.io (ADR 0023), com a ping key
 * ligada e um servidor local no lugar do hc-ping.com. Os slugs são os que o
 * dono acompanha no painel: mudar um deles é criar um check novo.
 *
 * <p>Sem a transação desfeita da classe base: o aviso de sucesso só sai depois
 * do commit da rotina.
 */
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class HealthchecksIT extends PostgresIntegrationTest {

    private static final List<String> DAILY_PINGS = List.of(
            "POST /chave-de-teste/finance-recorrencias?create=1",
            "POST /chave-de-teste/finance-consignado?create=1",
            "POST /chave-de-teste/finance-sessoes?create=1");

    private static final FakeHealthchecks healthchecks = FakeHealthchecks.start();

    @DynamicPropertySource
    static void pingTheLocalServer(DynamicPropertyRegistry registry) {
        registry.add("app.healthchecks.ping-key", () -> "chave-de-teste");
        registry.add("app.healthchecks.base-url", healthchecks::baseUrl);
    }

    @AfterAll
    static void stopServer() {
        healthchecks.close();
    }

    @Autowired
    RecurringMaterializationService recurring;

    @Autowired
    PayrollDebtService payroll;

    @Autowired
    SessionCleanupJob sessions;

    @Test
    void theCatchUpOnStartupAlsoReportsEachJob() {
        assertThat(healthchecks.pings()).containsAll(DAILY_PINGS);
    }

    @Test
    void eachDailyJobReportsToItsOwnCheck() {
        int before = healthchecks.pings().size();

        recurring.materializeDaily();
        payroll.settleDueInstallments();
        sessions.deleteExpiredSessions();

        List<String> pings = healthchecks.pings();
        assertThat(pings.subList(before, pings.size())).containsExactlyElementsOf(DAILY_PINGS);
    }
}
