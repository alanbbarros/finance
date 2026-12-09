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
    void apiAnswersUnderApiPrefix() throws Exception {
        HttpResponse<String> response = get("/api/cards");

        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(response.headers().firstValue("Content-Type"))
                .hasValueSatisfying(type -> assertThat(type).startsWith("application/json"));
    }

    @Test
    void unknownApiPathIsA404NotTheApp() throws Exception {
        HttpResponse<String> response = get("/api/does-not-exist");

        assertThat(response.statusCode()).isEqualTo(404);
        assertThat(response.body()).doesNotContain("<title>Finance");
    }

    @Test
    void healthProbesKeepTheirUrls() throws Exception {
        assertThat(get("/api/actuator/health/liveness").statusCode()).isEqualTo(200);
        assertThat(get("/api/actuator/health/readiness").statusCode()).isEqualTo(200);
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
