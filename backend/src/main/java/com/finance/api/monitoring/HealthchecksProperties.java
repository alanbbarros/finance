package com.finance.api.monitoring;

import java.net.URI;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Healthchecks.io, o aviso de que as rotinas diárias rodaram (ADR 0023).
 *
 * @param pingKey ping key do projeto no Healthchecks.io ({@code HEALTHCHECKS_PING_KEY}). É segredo: vai na URL de
 *     todo aviso. Vazia = desligado, nenhuma chamada sai (dev, sandbox, testes).
 * @param baseUrl endereço dos avisos; só os testes trocam.
 */
@ConfigurationProperties("app.healthchecks")
public record HealthchecksProperties(String pingKey, URI baseUrl) {

    public HealthchecksProperties {
        pingKey = pingKey == null ? "" : pingKey.strip();
    }

    public boolean enabled() {
        return !pingKey.isEmpty();
    }

    /** O {@code toString} padrão do record mostraria a chave. */
    @Override
    public String toString() {
        return "HealthchecksProperties[pingKey=" + (enabled() ? "***" : "") + ", baseUrl=" + baseUrl + "]";
    }
}
