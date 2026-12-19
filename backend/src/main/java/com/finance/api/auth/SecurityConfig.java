package com.finance.api.auth;

import jakarta.servlet.DispatcherType;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.AuthenticationFailureHandler;
import org.springframework.security.web.authentication.HttpStatusEntryPoint;
import org.springframework.security.web.authentication.logout.HttpStatusReturningLogoutSuccessHandler;
import org.springframework.security.web.csrf.CsrfFilter;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.security.web.savedrequest.NullRequestCache;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Login com Google no padrão BFF (ADR 0008): o backend faz o fluxo OIDC e guarda
 * os tokens; o navegador só recebe o cookie de sessão ({@code HttpOnly}), que
 * vive no Postgres (Spring Session JDBC).
 *
 * <ul>
 *   <li>Tudo em {@code /api} exige login, menos os health checks e a
 *       configuração pública do Angular ({@code /api/client-config}: o DSN do
 *       Sentry do navegador, para erro na tela de login também chegar lá). Sem
 *       sessão, a API responde 401 (nunca redirect): quem decide mostrar a tela
 *       de login é o Angular.
 *   <li>O shell do Angular ({@code /}, rotas, bundles) é público: não tem dado
 *       nenhum, e é ele que mostra o botão "Entrar com Google".
 *   <li>Os endpoints do OAuth também ficam sob {@code /api}, para um único
 *       proxy (dev) ou rota cobrir tudo o que é do backend.
 *   <li>CSRF no modo SPA: cookie {@code XSRF-TOKEN} legível pelo Angular, que o
 *       devolve no cabeçalho {@code X-XSRF-TOKEN} em todo POST/PUT/DELETE.
 * </ul>
 */
@Configuration(proxyBeanMethods = false)
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
@EnableConfigurationProperties(AuthProperties.class)
public class SecurityConfig {

    static final String AUTHORIZATION_BASE_URI = "/api/oauth2/authorization";
    static final String CALLBACK_URI = "/api/login/oauth2/code/*";
    static final String LOGOUT_URI = "/api/logout";

    /**
     * Leitura de arquivos estáticos ({@code main-ABCD1234.js}, {@code favicon.ico}):
     * pública e sem sessão. A resposta pode ir para cache público e não deve levar
     * cookie de ninguém, nem o {@code XSRF-TOKEN}.
     *
     * <p>Só GET e HEAD entram aqui. O CSRF continua ligado (o padrão do Spring),
     * mas não age: métodos de leitura não precisam de token, e o token, carregado
     * sob demanda, nunca é gerado nem gravado. Um POST para um arquivo estático
     * cai na cadeia principal, onde o CSRF barra como em qualquer escrita.
     */
    @Bean
    @Order(1)
    SecurityFilterChain staticFilesFilterChain(HttpSecurity http) throws Exception {
        http.securityMatcher(SecurityConfig::isStaticFileRead)
                .authorizeHttpRequests(auth -> auth.anyRequest().permitAll())
                .requestCache(cache -> cache.requestCache(new NullRequestCache()))
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS));
        return http.build();
    }

    static boolean isStaticFileRead(HttpServletRequest request) {
        String method = request.getMethod();
        String path = request.getRequestURI();
        // Só pedidos do navegador. O "/" vira um forward interno para o
        // index.html, que já passou pela cadeia principal com a sessão
        // carregada; nesta cadeia sem sessão, o Spring Security trataria o
        // usuário logado como um login novo e trocaria o id da sessão, com a
        // resposta já enviada: o navegador ficaria com o id antigo e deslogado.
        // Sem "%": o caminho aqui é o cru, mas o Spring MVC decodifica antes de
        // escolher o controller. "/%61pi/x.y" não começa com "/api/" e mesmo
        // assim chegaria a /api/x.y sem login. Nenhum arquivo do build tem "%";
        // na dúvida, a cadeia principal decide (ela casa o caminho decodificado).
        return request.getDispatcherType() == DispatcherType.REQUEST
                && ("GET".equals(method) || "HEAD".equals(method))
                && path.indexOf('%') < 0
                && !path.startsWith("/api/")
                && path.substring(path.lastIndexOf('/') + 1).contains(".");
    }

    @Bean
    @Order(2)
    SecurityFilterChain securityFilterChain(HttpSecurity http, OwnerOidcUserService ownerOidcUserService)
            throws Exception {
        http.authorizeHttpRequests(auth -> auth.requestMatchers(
                                "/api/actuator/health",
                                "/api/actuator/health/**",
                                "/api/actuator/info",
                                "/api/client-config")
                        .permitAll()
                        .requestMatchers("/api/**")
                        .authenticated()
                        .anyRequest()
                        .permitAll())
                .oauth2Login(login -> login
                        // Sem página de login gerada pelo Spring: a tela é do Angular.
                        .loginPage("/")
                        .authorizationEndpoint(endpoint -> endpoint.baseUri(AUTHORIZATION_BASE_URI))
                        .redirectionEndpoint(endpoint -> endpoint.baseUri(CALLBACK_URI))
                        .userInfoEndpoint(userInfo -> userInfo.oidcUserService(ownerOidcUserService))
                        .defaultSuccessUrl("/", true)
                        .failureHandler(loginFailureHandler()))
                .exceptionHandling(
                        errors -> errors.authenticationEntryPoint(new HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED)))
                .logout(logout -> logout.logoutUrl(LOGOUT_URI)
                        .logoutSuccessHandler(new HttpStatusReturningLogoutSuccessHandler(HttpStatus.NO_CONTENT)))
                // Sem "lembrar a URL pedida antes do login": o app sempre volta para "/".
                // Lembrar exigiria criar uma sessão (linha no banco) para cada
                // acesso anônimo à API, inclusive de robôs, acordando o Neon.
                .requestCache(cache -> cache.requestCache(new NullRequestCache()))
                // spa() = CookieCsrfTokenRepository.withHttpOnlyFalse() mais o
                // SpaCsrfTokenRequestHandler: aceita o valor cru do cookie no
                // cabeçalho (o que o Angular manda) e mantém a proteção BREACH
                // para o token renderizado no servidor.
                .csrf(csrf -> csrf.spa())
                .addFilterAfter(new CsrfCookieFilter(), CsrfFilter.class);
        return http.build();
    }

    /**
     * Conta fora da allowlist: 403 com uma página curta, sem dizer qual conta é a
     * autorizada. Outras falhas (state inválido, usuário cancelou no Google): 401.
     */
    private static AuthenticationFailureHandler loginFailureHandler() {
        return (request, response, exception) -> {
            boolean denied = exception instanceof OAuth2AuthenticationException oauth
                    && OwnerOidcUserService.NOT_OWNER.equals(oauth.getError().getErrorCode());
            response.setStatus(denied ? HttpServletResponse.SC_FORBIDDEN : HttpServletResponse.SC_UNAUTHORIZED);
            response.setContentType(MediaType.TEXT_HTML_VALUE);
            response.setCharacterEncoding(StandardCharsets.UTF_8.name());
            String message = denied ? "Esta conta não tem acesso ao Finance." : "Não foi possível concluir o login.";
            response.getWriter()
                    .write("<!doctype html><meta charset=\"utf-8\"><title>Finance</title>" + "<p>" + message
                            + "</p><p><a href=\"/\">Voltar</a></p>");
        };
    }

    /**
     * O token de CSRF é carregado sob demanda: sem quem o leia, o cookie
     * {@code XSRF-TOKEN} nunca é escrito e o primeiro POST do Angular leva 403.
     * Este filtro lê o token em toda resposta, o que grava o cookie.
     */
    static final class CsrfCookieFilter extends OncePerRequestFilter {

        @Override
        protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
                throws ServletException, IOException {
            CsrfToken token = (CsrfToken) request.getAttribute(CsrfToken.class.getName());
            if (token != null) {
                token.getToken();
            }
            chain.doFilter(request, response);
        }
    }
}
