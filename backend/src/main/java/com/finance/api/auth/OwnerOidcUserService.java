package com.finance.api.auth;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.security.oauth2.client.oidc.userinfo.OidcUserRequest;
import org.springframework.security.oauth2.client.oidc.userinfo.OidcUserService;
import org.springframework.security.oauth2.client.userinfo.OAuth2UserService;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.stereotype.Component;

/**
 * Allowlist de uma conta só (ADR 0008): depois que o Google autentica, só passa
 * quem tem o e-mail do dono <strong>verificado</strong> pelo Google. Qualquer
 * outra conta recebe 403 e nenhuma sessão autenticada é criada.
 */
@Component
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
public class OwnerOidcUserService implements OAuth2UserService<OidcUserRequest, OidcUser> {

    static final String NOT_OWNER = "not_owner";

    private static final Logger log = LoggerFactory.getLogger(OwnerOidcUserService.class);

    private final OAuth2UserService<OidcUserRequest, OidcUser> delegate;
    private final AuthProperties properties;

    @Autowired
    public OwnerOidcUserService(AuthProperties properties) {
        this(new OidcUserService(), properties);
    }

    OwnerOidcUserService(OAuth2UserService<OidcUserRequest, OidcUser> delegate, AuthProperties properties) {
        this.delegate = delegate;
        this.properties = properties;
        if (properties.ownerEmail().isEmpty()) {
            log.warn("app.auth.owner-email vazio: nenhuma conta consegue entrar (APP_OWNER_EMAIL)");
        }
    }

    @Override
    public OidcUser loadUser(OidcUserRequest request) throws OAuth2AuthenticationException {
        OidcUser user = delegate.loadUser(request);
        if (!isOwner(user)) {
            // Sem o e-mail no log: é dado pessoal de quem tentou entrar.
            log.warn("Login recusado: conta fora da allowlist");
            throw new OAuth2AuthenticationException(new OAuth2Error(NOT_OWNER, "Conta sem acesso", null));
        }
        return user;
    }

    private boolean isOwner(OidcUser user) {
        String owner = properties.ownerEmail();
        return !owner.isEmpty()
                && Boolean.TRUE.equals(user.getEmailVerified())
                && owner.equalsIgnoreCase(user.getEmail());
    }
}
