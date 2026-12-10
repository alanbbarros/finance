package com.finance.api.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.matchesPattern;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.oidcLogin;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.finance.api.support.PostgresIntegrationTest;
import java.net.URI;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.OidcLoginRequestPostProcessor;
import org.springframework.test.web.servlet.MockMvc;

/** Login Google no padrão BFF (ADR 0008): o que abre sem login, o que exige, e o CSRF. */
@SpringBootTest(
        webEnvironment = SpringBootTest.WebEnvironment.MOCK,
        properties = "SENTRY_FRONTEND_DSN=" + SecurityIT.FRONTEND_DSN)
@AutoConfigureMockMvc
class SecurityIT extends PostgresIntegrationTest {

    /** DSN de mentira: só confere que o valor chega ao Angular. */
    static final String FRONTEND_DSN = "https://public@o0.ingest.sentry.io/0";

    @Autowired
    MockMvc mvc;

    private static OidcLoginRequestPostProcessor owner() {
        return oidcLogin()
                .idToken(token -> token.claim("email", "owner@example.test")
                        .claim("email_verified", true)
                        .claim("name", "Dono"));
    }

    @Test
    void apiRequiresLoginAndAnswers401InsteadOfRedirecting() throws Exception {
        mvc.perform(get("/api/cards")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/me")).andExpect(status().isUnauthorized());
    }

    @Test
    void percentEncodedApiPathStillRequiresLogin() throws Exception {
        // "%61" = "a": o Spring MVC decodifica e chega ao controller de /api;
        // a segurança tem de enxergar o mesmo caminho.
        mvc.perform(get(URI.create("/%61pi/cards"))).andExpect(status().isUnauthorized());
        mvc.perform(get(URI.create("/%61pi/budget-plans/2026.12"))).andExpect(status().isUnauthorized());
    }

    @Test
    void healthChecksStayOpenForTheKeepAliveAndTheRenderProbe() throws Exception {
        mvc.perform(get("/api/actuator/health/liveness")).andExpect(status().isOk());
        mvc.perform(get("/api/actuator/health/readiness")).andExpect(status().isOk());
    }

    @Test
    void infoIsOpenAndIdentifiesTheInstanceForTheDeployWorkflow() throws Exception {
        mvc.perform(get("/api/actuator/info"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.instance.id").isString());
    }

    @Test
    void clientConfigIsOpenSoErrorsOnTheLoginScreenAlsoReachSentry() throws Exception {
        mvc.perform(get("/api/client-config"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.sentry.dsn").value(FRONTEND_DSN))
                // Os mesmos do Sentry do backend: environment padrão fora do
                // Render e a versão do pom (filtrada pelo Maven, não o marcador).
                .andExpect(jsonPath("$.sentry.environment").value("local"))
                .andExpect(jsonPath("$.sentry.release").value(matchesPattern("\\d+\\.\\d+\\.\\d+")));
    }

    @Test
    void angularShellIsPublicAndSpringGeneratesNoLoginPage() throws Exception {
        // "/" vira um forward para o index.html, que o MockMvc não segue.
        mvc.perform(get("/")).andExpect(status().isOk());
        for (String route : new String[] {"/login", "/cartoes"}) {
            String body = mvc.perform(get(route))
                    .andExpect(status().isOk())
                    .andReturn()
                    .getResponse()
                    .getContentAsString();
            assertThat(body).as(route).contains("<title>Finance");
        }
    }

    @Test
    void loginStartsAtGoogleAndComesBackUnderApi() throws Exception {
        String location = mvc.perform(get("/api/oauth2/authorization/google"))
                .andExpect(status().isFound())
                .andReturn()
                .getResponse()
                .getHeader("Location");

        assertThat(location)
                .startsWith("https://accounts.google.com/")
                .contains("scope=openid%20email%20profile")
                .contains("redirect_uri=http://localhost/api/login/oauth2/code/google");
    }

    @Test
    void meReturnsOnlyNameEmailAndPicture() throws Exception {
        mvc.perform(get("/api/me").with(owner()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.email").value("owner@example.test"))
                .andExpect(jsonPath("$.name").value("Dono"))
                .andExpect(jsonPath("$.length()").value(3));
    }

    @Test
    void writesWithoutTheCsrfTokenAreRefused() throws Exception {
        mvc.perform(post("/api/categories")
                        .with(owner())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isForbidden());
    }

    @Test
    void writesWithTheCsrfTokenGetThrough() throws Exception {
        // 400 = chegou ao controller (corpo inválido); 403 seria o CSRF barrando.
        mvc.perform(post("/api/categories")
                        .with(owner())
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void writesToStaticFilesAreAlsoCheckedForCsrf() throws Exception {
        // Só a leitura de arquivos estáticos tem cadeia própria; uma escrita cai
        // na cadeia principal e o CSRF barra antes de qualquer outra coisa.
        mvc.perform(post("/main-ABCD1234.js")).andExpect(status().isForbidden());
        mvc.perform(delete("/favicon.ico")).andExpect(status().isForbidden());
    }

    @Test
    void logoutNeedsCsrfAndAnswers204() throws Exception {
        mvc.perform(post("/api/logout").with(owner())).andExpect(status().isForbidden());
        mvc.perform(post("/api/logout").with(owner()).with(csrf())).andExpect(status().isNoContent());
    }
}
