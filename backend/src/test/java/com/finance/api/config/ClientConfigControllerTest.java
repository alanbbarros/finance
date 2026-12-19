package com.finance.api.config;

import static org.assertj.core.api.Assertions.assertThat;

import com.finance.api.config.ClientConfigController.SentryConfig;
import org.junit.jupiter.api.Test;

/** O Angular só liga o Sentry quando o backend entrega um DSN (ADR 0023). */
class ClientConfigControllerTest {

    private static final String DSN = "https://public@o0.ingest.sentry.io/0";

    @Test
    void withoutTheFrontendDsnTheBrowserSdkStaysOff() {
        assertThat(new ClientConfigController("", "local", "0.3.1")
                        .clientConfig()
                        .sentry())
                .isNull();
        assertThat(new ClientConfigController("  ", "local", "0.3.1")
                        .clientConfig()
                        .sentry())
                .isNull();
        assertThat(new ClientConfigController(null, "local", "0.3.1")
                        .clientConfig()
                        .sentry())
                .isNull();
    }

    @Test
    void withTheDsnTheBrowserGetsTheBackendEnvironmentAndRelease() {
        ClientConfigController controller = new ClientConfigController(" " + DSN + "\n", "production", "0.3.1");

        assertThat(controller.clientConfig().sentry()).isEqualTo(new SentryConfig(DSN, "production", "0.3.1"));
    }
}
