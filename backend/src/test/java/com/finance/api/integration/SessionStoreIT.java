package com.finance.api.integration;

import static org.assertj.core.api.Assertions.assertThat;

import com.finance.api.auth.SessionCleanupJob;
import com.finance.api.support.PostgresIntegrationTest;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.env.Environment;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Sessões no Postgres (ADR 0008) e limpeza uma vez por dia (ADR 0018). Sem a
 * transação desfeita da classe base: a sessão é gravada pelo servidor em outra
 * transação, e o teste precisa enxergar o que foi de fato gravado.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class SessionStoreIT extends PostgresIntegrationTest {

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    SessionCleanupJob cleanup;

    @Autowired
    Environment env;

    @AfterEach
    void deleteSessions() {
        jdbc.update("delete from spring_session");
    }

    @Test
    void loginInProgressIsKeptInPostgresBehindAnHttpOnlyCookie() throws Exception {
        HttpResponse<Void> response = HttpClient.newHttpClient()
                .send(
                        HttpRequest.newBuilder(
                                        URI.create("http://localhost:" + port + "/api/oauth2/authorization/google"))
                                .build(),
                        HttpResponse.BodyHandlers.discarding());

        assertThat(response.statusCode()).isEqualTo(302);
        assertThat(response.headers().allValues("Set-Cookie"))
                .anySatisfy(cookie -> assertThat(cookie).startsWith("SESSION=").contains("HttpOnly", "SameSite=Lax"));
        assertThat(jdbc.queryForObject("select count(*) from spring_session", Integer.class))
                .isEqualTo(1);
    }

    @Test
    void responsesCarryTheCsrfCookieTheAngularEchoesBack() throws Exception {
        // Servidor real: o csrf() do spring-security-test troca o repositório de
        // tokens no MockMvc e mascararia a falta deste cookie.
        HttpResponse<Void> response = HttpClient.newHttpClient()
                .send(
                        HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/actuator/health/liveness"))
                                .build(),
                        HttpResponse.BodyHandlers.discarding());

        // Legível pelo JavaScript (sem HttpOnly): o Angular copia o valor para o
        // cabeçalho X-XSRF-TOKEN. O cookie de sessão é que é HttpOnly.
        assertThat(response.headers().allValues("Set-Cookie"))
                .anySatisfy(
                        cookie -> assertThat(cookie).startsWith("XSRF-TOKEN=").doesNotContain("HttpOnly"));
    }

    @Test
    void anonymousApiCallsCreateNoSession() throws Exception {
        HttpResponse<Void> response = HttpClient.newHttpClient()
                .send(
                        HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/cards"))
                                .build(),
                        HttpResponse.BodyHandlers.discarding());

        assertThat(response.statusCode()).isEqualTo(401);
        assertThat(response.headers().allValues("Set-Cookie")).noneMatch(cookie -> cookie.startsWith("SESSION="));
        assertThat(jdbc.queryForObject("select count(*) from spring_session", Integer.class))
                .isZero();
    }

    @Test
    void dailyCleanupDeletesOnlyExpiredSessions() {
        long now = System.currentTimeMillis();
        insertSession("expired", now - 1_000);
        insertSession("valid", now + 3_600_000);

        cleanup.cleanUpExpiredSessions();

        assertThat(jdbc.queryForList("select primary_id from spring_session", String.class))
                .singleElement()
                .satisfies(id -> assertThat(id.strip()).isEqualTo("valid"));
    }

    @Test
    void springSessionsOwnEveryMinuteCleanupIsOff() {
        assertThat(env.getProperty("spring.session.jdbc.cleanup-cron")).isEqualTo("-");
    }

    private void insertSession(String id, long expiryTime) {
        jdbc.update(
                "insert into spring_session (primary_id, session_id, creation_time, last_access_time,"
                        + " max_inactive_interval, expiry_time) values (?, ?, 0, 0, 60, ?)",
                id,
                id,
                expiryTime);
    }
}
