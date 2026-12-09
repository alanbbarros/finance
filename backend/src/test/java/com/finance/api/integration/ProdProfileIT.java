package com.finance.api.integration;

import static org.assertj.core.api.Assertions.assertThat;

import com.finance.api.support.PostgresIntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.env.Environment;
import org.springframework.test.context.ActiveProfiles;

/**
 * Sobe o app com o perfil {@code prod}, para um erro no
 * {@code application-prod.yml} aparecer no CI e não só no deploy. A conexão
 * real vem do Testcontainers; as variáveis abaixo só satisfazem os
 * placeholders sem valor padrão do perfil.
 */
@ActiveProfiles("prod")
@SpringBootTest(
        webEnvironment = SpringBootTest.WebEnvironment.NONE,
        properties = {
            "SPRING_DATASOURCE_URL=jdbc:postgresql://unused/unused",
            "SPRING_DATASOURCE_USERNAME=unused",
            "SPRING_DATASOURCE_PASSWORD=unused",
            "GOOGLE_CLIENT_ID=unused",
            "GOOGLE_CLIENT_SECRET=unused",
            "APP_OWNER_EMAIL=owner@example.test"
        })
class ProdProfileIT extends PostgresIntegrationTest {

    @Autowired
    Environment env;

    @Test
    void sessionCookieOnlyTravelsOverHttps() {
        assertThat(env.getProperty("server.servlet.session.cookie.secure")).isEqualTo("true");
        assertThat(env.getProperty("server.servlet.session.cookie.http-only")).isEqualTo("true");
    }

    @Test
    void logsAsJsonAndTrustsTheProxyHeaders() {
        assertThat(env.getProperty("logging.structured.format.console")).isEqualTo("ecs");
        assertThat(env.getProperty("server.forward-headers-strategy")).isEqualTo("framework");
    }
}
