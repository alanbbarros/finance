package com.finance.api.auth;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.servlet.DispatcherType;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

/** Quem cai na cadeia dos arquivos estáticos (sem sessão) e quem fica na principal. */
class SecurityConfigTest {

    private static MockHttpServletRequest request(String method, String path) {
        MockHttpServletRequest request = new MockHttpServletRequest(method, path);
        request.setDispatcherType(DispatcherType.REQUEST);
        return request;
    }

    @Test
    void browserReadsOfFilesWithAnExtensionAreStatic() {
        assertThat(SecurityConfig.isStaticFileRead(request("GET", "/main-ABCD1234.js")))
                .isTrue();
        assertThat(SecurityConfig.isStaticFileRead(request("HEAD", "/favicon.ico")))
                .isTrue();
    }

    @Test
    void writesRoutesAndTheApiStayInTheMainChain() {
        assertThat(SecurityConfig.isStaticFileRead(request("POST", "/main-ABCD1234.js")))
                .isFalse();
        assertThat(SecurityConfig.isStaticFileRead(request("GET", "/cartoes"))).isFalse();
        assertThat(SecurityConfig.isStaticFileRead(request("GET", "/api/me"))).isFalse();
        assertThat(SecurityConfig.isStaticFileRead(request("GET", "/%61pi/budget-plans/2026.12")))
                .isFalse();
        assertThat(SecurityConfig.isStaticFileRead(request("GET", "/api/actuator/health.json")))
                .isFalse();
    }

    @Test
    void theInternalForwardOfSlashToIndexHtmlStaysInTheMainChain() {
        // Na cadeia sem sessão, o usuário logado do forward pareceria um login
        // novo, e o Spring Security trocaria o id da sessão (o navegador ficaria
        // com o antigo, deslogado).
        MockHttpServletRequest forward = request("GET", "/index.html");
        forward.setDispatcherType(DispatcherType.FORWARD);

        assertThat(SecurityConfig.isStaticFileRead(forward)).isFalse();
    }
}
