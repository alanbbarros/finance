package com.finance.api.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

import com.finance.api.config.TimeConfig;
import com.finance.api.monitoring.HealthchecksPinger;
import com.finance.api.support.TestClocks;
import com.finance.api.support.TestHealthchecks;
import java.lang.reflect.Method;
import java.time.Clock;
import java.time.Duration;
import java.time.ZonedDateTime;
import org.junit.jupiter.api.Test;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.scheduling.support.CronExpression;

/** Quando a limpeza de sessões roda (ADR 0018 e 0022). */
class SessionCleanupJobTest {

    private final Method job = method("deleteExpiredSessions");

    private static Method method(String name) {
        try {
            return SessionCleanupJob.class.getMethod(name);
        } catch (NoSuchMethodException e) {
            throw new AssertionError(e);
        }
    }

    @Test
    void runsOnceADayJustAfterMidnightInSaoPaulo() {
        Scheduled scheduled = job.getAnnotation(Scheduled.class);
        CronExpression cron = CronExpression.parse(scheduled.cron());
        // 23h59 de Brasília = 02h59 UTC do dia seguinte: o "dia" é o de São Paulo.
        ZonedDateTime before = ZonedDateTime.parse("2026-12-09T23:59:00-03:00[America/Sao_Paulo]");

        ZonedDateTime first = cron.next(before);
        ZonedDateTime second = cron.next(first);

        assertThat(scheduled.zone()).isEqualTo(TimeConfig.ZONE_ID);
        assertThat(first).isEqualTo(ZonedDateTime.parse("2026-12-10T00:20:00-03:00[America/Sao_Paulo]"));
        // No máximo uma consulta por dia: o Neon pode dormir no resto do tempo.
        assertThat(Duration.between(first, second)).isEqualTo(Duration.ofDays(1));
    }

    @Test
    void alsoRunsWhenTheAppStarts() {
        // O Render pode reiniciar o container a qualquer hora: se ele estava fora
        // do ar às 00:20, a limpeza acontece na subida.
        Method onStartup = method("deleteExpiredSessionsOnStartup");
        assertThat(onStartup.getAnnotation(EventListener.class).value()).containsExactly(ApplicationReadyEvent.class);
    }

    @Test
    void reportsToItsHealthcheck() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        HealthchecksPinger healthchecks = TestHealthchecks.mockPinger();
        Clock clock = TestClocks.saoPaulo("2026-12-10T00:20");

        new SessionCleanupJob(jdbc, clock, healthchecks).deleteExpiredSessions();

        verify(healthchecks).run(eq("finance-sessoes"), any());
        verify(jdbc).update(anyString(), eq(clock.millis()));
    }
}
