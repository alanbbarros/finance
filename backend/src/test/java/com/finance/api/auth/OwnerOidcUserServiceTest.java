package com.finance.api.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;

class OwnerOidcUserServiceTest {

    private static final String OWNER = "owner@example.test";

    private static OidcUser googleUser(String email, Boolean verified) {
        OidcIdToken.Builder token = OidcIdToken.withTokenValue("token")
                .issuedAt(Instant.now())
                .expiresAt(Instant.now().plusSeconds(60))
                .subject("google-sub")
                .claim("email", email);
        if (verified != null) {
            token.claim("email_verified", verified);
        }
        return new DefaultOidcUser(List.of(), token.build());
    }

    private static OwnerOidcUserService service(String owner, OidcUser fromGoogle) {
        return new OwnerOidcUserService(request -> fromGoogle, new AuthProperties(owner));
    }

    @Test
    void ownerWithVerifiedEmailGetsIn() {
        OidcUser user = googleUser(OWNER, true);

        assertThat(service(OWNER, user).loadUser(null)).isSameAs(user);
    }

    @Test
    void emailComparisonIgnoresCaseAndSurroundingSpaces() {
        OidcUser user = googleUser("Owner@Example.TEST", true);

        assertThat(service("  " + OWNER + " ", user).loadUser(null)).isSameAs(user);
    }

    @Test
    void anyOtherAccountIsRejected() {
        assertRejected(service(OWNER, googleUser("someone@example.test", true)));
    }

    @Test
    void ownerEmailNotVerifiedByGoogleIsRejected() {
        assertRejected(service(OWNER, googleUser(OWNER, false)));
        assertRejected(service(OWNER, googleUser(OWNER, null)));
    }

    @Test
    void withoutConfiguredOwnerNobodyGetsIn() {
        assertRejected(service("", googleUser(OWNER, true)));
        assertRejected(service(null, googleUser("", true)));
    }

    private static void assertRejected(OwnerOidcUserService service) {
        assertThatThrownBy(() -> service.loadUser(null))
                .isInstanceOfSatisfying(
                        OAuth2AuthenticationException.class,
                        e -> assertThat(e.getError().getErrorCode()).isEqualTo(OwnerOidcUserService.NOT_OWNER));
    }
}
