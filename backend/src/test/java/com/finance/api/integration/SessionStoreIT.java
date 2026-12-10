package com.finance.api.integration;

import static org.assertj.core.api.Assertions.assertThat;

import com.finance.api.auth.SessionCleanupJob;
import com.finance.api.config.TimeConfig;
import com.finance.api.support.PostgresIntegrationTest;
import com.finance.api.support.TestHealthchecks;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Clock;
import java.time.Instant;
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
    Environment env;

    @Autowired
    SessionCleanupJob cleanup;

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
    void theCookieValueEchoedInTheHeaderPassesCsrf() throws Exception {
        // O que o Angular faz: lê o cookie XSRF-TOKEN e devolve o valor cru no
        // cabeçalho X-XSRF-TOKEN. Servidor real, sem login: o CSRF vem antes da
        // autorização, então 401 = passou pelo CSRF e parou no login; 403 = o
        // CSRF barrou.
        HttpClient http = HttpClient.newHttpClient();
        String token = http
                .send(
                        HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/actuator/health/liveness"))
                                .build(),
                        HttpResponse.BodyHandlers.discarding())
                .headers()
                .allValues("Set-Cookie")
                .stream()
                .filter(cookie -> cookie.startsWith("XSRF-TOKEN="))
                .map(cookie -> cookie.substring("XSRF-TOKEN=".length(), cookie.indexOf(';')))
                .findFirst()
                .orElseThrow();

        assertThat(post(http, "/api/categories", token, token).statusCode()).isEqualTo(401);
        assertThat(post(http, "/api/categories", token, null).statusCode()).isEqualTo(403);
        assertThat(post(http, "/api/categories", token, "outro-" + token).statusCode())
                .isEqualTo(403);
        assertThat(post(http, "/api/logout", token, token).statusCode()).isEqualTo(204);
        assertThat(post(http, "/api/logout", token, null).statusCode()).isEqualTo(403);
    }

    private HttpResponse<Void> post(HttpClient http, String path, String cookie, String header) throws Exception {
        HttpRequest.Builder request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                .header("Cookie", "XSRF-TOKEN=" + cookie)
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString("{}"));
        if (header != null) {
            request.header("X-XSRF-TOKEN", header);
        }
        return http.send(request.build(), HttpResponse.BodyHandlers.discarding());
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
    void dailyCleanupDeletesOnlySessionsExpiredAtTheClocksInstant() {
        Instant now = Instant.parse("2026-12-10T03:20:00Z"); // 00:20 em São Paulo
        long nowMillis = now.toEpochMilli();
        insertSession("expired", nowMillis - 1);
        jdbc.update(
                "insert into spring_session_attributes (session_primary_id, attribute_name, attribute_bytes)"
                        + " values (?, ?, ?)",
                "expired",
                "SPRING_SECURITY_CONTEXT",
                new byte[] {0});
        insertSession("expires-now", nowMillis);
        insertSession("valid", nowMillis + 3_600_000);

        new SessionCleanupJob(jdbc, Clock.fixed(now, TimeConfig.ZONE), TestHealthchecks.mockPinger())
                .deleteExpiredSessions();

        assertThat(jdbc.queryForList("select trim(primary_id) from spring_session order by 1", String.class))
                .containsExactly("expires-now", "valid");
        // Os atributos da sessão apagada saem junto (ON DELETE CASCADE).
        assertThat(jdbc.queryForObject("select count(*) from spring_session_attributes", Integer.class))
                .isZero();
    }

    @Test
    void theCleanupBeanUsesTheAppClock() {
        // O relógio do app é o de agora: a sessão de 1 s atrás expirou, a de
        // daqui a 1 h não.
        long now = System.currentTimeMillis();
        insertSession("expired", now - 1_000);
        insertSession("valid", now + 3_600_000);

        cleanup.deleteExpiredSessions();

        assertThat(jdbc.queryForList("select trim(primary_id) from spring_session", String.class))
                .containsExactly("valid");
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
