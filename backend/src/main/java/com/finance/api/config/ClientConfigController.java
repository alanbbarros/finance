package com.finance.api.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Configuração pública do Angular, lida na abertura do app, antes do login: erro na tela de login também interessa.
 *
 * <p>Hoje só o Sentry do navegador (ADR 0023). A mesma imagem roda em dev, sandbox e produção, então o DSN não pode
 * entrar no build do Angular: chega aqui em tempo de execução. O DSN de frontend é público por natureza (iria para o
 * navegador de qualquer jeito) e só permite enviar eventos. Sem {@code SENTRY_FRONTEND_DSN}, {@code sentry} vem
 * {@code null} e o Angular nem baixa o SDK. Environment e release são os do Sentry do backend, para um erro do
 * navegador e um do servidor caírem na mesma release.
 */
@RestController
public class ClientConfigController {

    public record ClientConfig(SentryConfig sentry) {}

    public record SentryConfig(String dsn, String environment, String release) {}

    private final ClientConfig config;

    public ClientConfigController(
            @Value("${app.frontend.sentry-dsn:}") String dsn,
            @Value("${sentry.environment:local}") String environment,
            @Value("${sentry.release:}") String release) {
        String trimmed = dsn == null ? "" : dsn.strip();
        this.config = new ClientConfig(trimmed.isEmpty() ? null : new SentryConfig(trimmed, environment, release));
    }

    @GetMapping("/client-config")
    public ClientConfig clientConfig() {
        return config;
    }
}
