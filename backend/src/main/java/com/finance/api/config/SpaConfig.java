package com.finance.api.config;

import java.io.IOException;
import java.time.Duration;
import java.util.regex.Pattern;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.method.HandlerTypePredicate;
import org.springframework.web.servlet.config.annotation.PathMatchConfigurer;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;
import org.springframework.web.servlet.resource.PathResourceResolver;

/**
 * Um processo só serve a API e o Angular (ADR 0017): mesma origem, sem CORS e
 * sem nginx na frente.
 *
 * <ul>
 *   <li>Todo {@code @RestController} responde sob {@code /api}; o resto da
 *       árvore de URLs é do frontend.
 *   <li>Arquivos com hash no nome (o build do Angular muda o nome a cada
 *       versão) ficam em cache por 1 ano; qualquer outro arquivo, inclusive o
 *       {@code index.html}, é revalidado a cada acesso, para um deploy novo
 *       aparecer sem o usuário limpar o cache.
 *   <li>Rotas do Angular ({@code /cartoes}, {@code /acerto}...) não existem
 *       como arquivo: devolvem o {@code index.html} e o roteador do Angular
 *       resolve no navegador. Caminhos de {@code /api} nunca caem nesse
 *       fallback, para um endpoint errado dar 404 e não uma página HTML.
 * </ul>
 */
@Configuration(proxyBeanMethods = false)
public class SpaConfig implements WebMvcConfigurer {

    static final String API_PREFIX = "/api";

    private static final String STATIC = "classpath:/static/";

    /** Ex.: {@code main-ABCD1234.js}, {@code chunk-QCHVYWE7.js}, {@code styles-5INURTSO.css}. */
    private static final String HASHED_FILE = "/{file:[\\w.-]+-[A-Z0-9]{8,}\\.(?:js|css|woff2?|ttf|svg|png|jpg|webp)}";

    @Override
    public void configurePathMatch(PathMatchConfigurer configurer) {
        configurer.addPathPrefix(API_PREFIX, HandlerTypePredicate.forAnnotation(RestController.class));
    }

    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {
        registry.addResourceHandler(HASHED_FILE, "/media" + HASHED_FILE)
                .addResourceLocations(STATIC, STATIC + "media/")
                .setCacheControl(
                        CacheControl.maxAge(Duration.ofDays(365)).cachePublic().immutable());

        registry.addResourceHandler("/**")
                .addResourceLocations(STATIC)
                .setCacheControl(CacheControl.noCache())
                .resourceChain(true)
                .addResolver(new SpaFallbackResolver());
    }

    /** Devolve o arquivo pedido ou, para rotas do Angular, o {@code index.html}. */
    static class SpaFallbackResolver extends PathResourceResolver {

        private static final Pattern STATIC_FILE = Pattern.compile(
                "\\.(?:js|mjs|map|css|html|ico|png|jpe?g|gif|svg|webp|woff2?|ttf|json|txt|xml|webmanifest)$",
                Pattern.CASE_INSENSITIVE);

        @Override
        protected Resource getResource(String resourcePath, Resource location) throws IOException {
            Resource requested = location.createRelative(resourcePath);
            if (requested.exists() && requested.isReadable()) {
                return requested;
            }
            if (isApi(resourcePath) || looksLikeAFile(resourcePath)) {
                return null;
            }
            Resource index = location.createRelative("index.html");
            return index.exists() && index.isReadable() ? index : null;
        }

        private static boolean isApi(String path) {
            String api = API_PREFIX.substring(1);
            return path.equals(api) || path.startsWith(api + "/");
        }

        /**
         * {@code /favicon.ico} ausente deve dar 404, não o HTML do app. Só
         * extensões de arquivo estático contam, para uma rota com ponto
         * (ex.: {@code /relatorio/v1.2}) continuar abrindo o Angular.
         */
        private static boolean looksLikeAFile(String path) {
            return STATIC_FILE.matcher(path).find();
        }
    }
}
