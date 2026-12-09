package com.finance.api.integration;

import static org.assertj.core.api.Assertions.assertThat;

import com.finance.api.config.WebConfig;
import com.finance.api.support.PostgresIntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;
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
            "SPRING_DATASOURCE_PASSWORD=unused"
        })
class ProdProfileIT extends PostgresIntegrationTest {

    @Autowired
    ApplicationContext context;

    @Autowired
    Environment env;

    @Test
    void noCorsOriginsAreAllowedInProduction() {
        assertThat(context.getBeanNamesForType(WebConfig.class)).isEmpty();
    }

    @Test
    void logsAsJsonAndTrustsTheProxyHeaders() {
        assertThat(env.getProperty("logging.structured.format.console")).isEqualTo("ecs");
        assertThat(env.getProperty("server.forward-headers-strategy")).isEqualTo("framework");
    }
}
