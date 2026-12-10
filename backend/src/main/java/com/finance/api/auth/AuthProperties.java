package com.finance.api.auth;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * @param ownerEmail e-mail da única conta Google com acesso (allowlist, ADR 0008).
 *     Vazio = ninguém entra: o app falha fechado, nunca aberto.
 */
@ConfigurationProperties("app.auth")
public record AuthProperties(String ownerEmail) {

    public AuthProperties {
        ownerEmail = ownerEmail == null ? "" : ownerEmail.strip();
    }
}
