package com.finance.api.integration;

import static org.assertj.core.api.Assertions.assertThat;

import com.finance.api.support.PostgresIntegrationTest;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;

/**
 * O mesmo processo serve a API e o Angular (ADR 0017). Usa o {@code index.html}
 * e o bundle de mentira de {@code src/test/resources/static}.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class SpaRoutingIT extends PostgresIntegrationTest {

    private final HttpClient http = HttpClient.newHttpClient();

    @Value("${local.server.port}")
    int port;

    @Test
    void apiWithoutLoginIsA401NotTheApp() throws Exception {
        for (String path : new String[] {"/api/cards", "/api/does-not-exist"}) {
            HttpResponse<String> response = get(path);

            assertThat(response.statusCode()).as(path).isEqualTo(401);
            assertThat(response.body()).as(path).doesNotContain("<title>Finance");
        }
    }

    @Test
    void healthProbesKeepTheirUrls() throws Exception {
        assertThat(get("/api/actuator/health/liveness").statusCode()).isEqualTo(200);
        assertThat(get("/api/actuator/health/readiness").statusCode()).isEqualTo(200);
    }

    @Test
    void clientConfigOpensWithoutLoginAndCreatesNoSession() throws Exception {
        // O Angular lê a cada abertura, logado ou não: uma sessão por acesso
        // anônimo seria uma linha no banco e acordaria o Neon (ADR 0018). Por
        // HTTP de verdade: o MockMvc com o suporte de teste do Spring Security
        // cria sessão sozinho.
        HttpResponse<String> response = get("/api/client-config");

        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(response.body()).isEqualTo("{\"sentry\":null}");
        assertThat(response.headers().allValues("Set-Cookie")).noneMatch(cookie -> cookie.startsWith("SESSION="));
    }

    @Test
    void angularRoutesFallBackToIndexWithoutCache() throws Exception {
        for (String route : new String[] {"/", "/cartoes", "/lancamentos/2026-06", "/relatorio/v1.2"}) {
            HttpResponse<String> response = get(route);

            assertThat(response.statusCode()).as(route).isEqualTo(200);
            assertThat(response.body()).as(route).contains("<title>Finance");
            assertThat(response.headers().firstValue("Cache-Control")).as(route).hasValue("no-cache");
        }
    }

    @Test
    void hashedBundlesAreCachedForAYear() throws Exception {
        HttpResponse<String> response = get("/main-ABCD1234.js");

        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(response.headers().firstValue("Cache-Control"))
                .hasValueSatisfying(value -> assertThat(value).contains("max-age=31536000", "immutable"));
        // Cache público: a resposta não pode carregar o cookie de CSRF de ninguém.
        assertThat(response.headers().allValues("Set-Cookie")).isEmpty();
    }

    @Test
    void missingFileIsA404NotTheApp() throws Exception {
        assertThat(get("/favicon-missing.ico").statusCode()).isEqualTo(404);
        assertThat(get("/main-ZZZZ9999.js").statusCode()).isEqualTo(404);
    }

    private HttpResponse<String> get(String path) throws IOException, InterruptedException {
        HttpRequest request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                .build();
        return http.send(request, HttpResponse.BodyHandlers.ofString());
    }
}
