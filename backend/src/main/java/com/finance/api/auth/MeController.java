package com.finance.api.auth;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Quem está logado. O Angular chama ao abrir: 200 = mostra o app; 401 = mostra
 * a tela de login. Nenhum token sai do backend, só nome, e-mail e foto.
 */
@RestController
public class MeController {

    public record Me(String name, String email, String picture) {}

    @GetMapping("/me")
    public Me me(@AuthenticationPrincipal OidcUser user) {
        return new Me(user.getFullName(), user.getEmail(), user.getPicture());
    }
}
