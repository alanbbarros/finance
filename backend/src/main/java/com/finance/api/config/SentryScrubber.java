package com.finance.api.config;

import io.sentry.Breadcrumb;
import io.sentry.Hint;
import io.sentry.SentryEvent;
import io.sentry.SentryOptions;
import io.sentry.protocol.Message;
import io.sentry.protocol.Request;
import io.sentry.protocol.SentryException;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;
import org.springframework.stereotype.Component;

/**
 * Último filtro antes de um erro sair para o Sentry (ADR 0023): nada de valores financeiros nem dados pessoais.
 *
 * <p>O starter do Sentry registra sozinho um bean deste tipo. Corpo, cookies, query string e usuário da requisição
 * nunca saem; nas mensagens de erro e nos breadcrumbs, valores com centavos, e-mails e CPFs viram marcadores.
 */
@Component
public class SentryScrubber implements SentryOptions.BeforeSendCallback {

    private static final List<Map.Entry<Pattern, String>> MASKS = List.of(
            Map.entry(Pattern.compile("\\b\\d{3}\\.\\d{3}\\.\\d{3}-\\d{2}\\b"), "[cpf]"),
            Map.entry(Pattern.compile("[\\w.+-]+@[\\w-]+(\\.[\\w-]+)+"), "[email]"),
            // Detalhe de constraint do Postgres: "Key (description)=(Mercado X)".
            Map.entry(Pattern.compile("\\)=\\([^)]*\\)"), ")=([dado])"),
            // Outro detalhe de constraint do Postgres, com a linha inteira: "Failing row contains (1, Mercado X, ...)".
            Map.entry(Pattern.compile("(?s)(Failing row contains )\\(.*\\)"), "$1([dado])"),
            // 1.234,56 · 1234,56 · 1234.56 · -10.00, sem pegar pedaço de data
            // (15.12.2026) nem de IP (192.168.10.20).
            Map.entry(
                    Pattern.compile("(?<![\\d.,])-?(?:\\d{1,3}(?:[.\\s]\\d{3})*,\\d{2}|\\d+[.,]\\d{2})(?![.,]?\\d)"),
                    "[valor]"));

    private static final List<String> SAFE_HEADERS = List.of("user-agent", "content-type", "accept");

    @Override
    public SentryEvent execute(SentryEvent event, Hint hint) {
        event.setUser(null);
        scrubRequest(event.getRequest());
        scrubMessage(event.getMessage());
        if (event.getExceptions() != null) {
            for (SentryException exception : event.getExceptions()) {
                exception.setValue(mask(exception.getValue()));
            }
        }
        if (event.getBreadcrumbs() != null) {
            for (Breadcrumb breadcrumb : event.getBreadcrumbs()) {
                breadcrumb.setMessage(mask(breadcrumb.getMessage()));
                breadcrumb.getData().clear();
            }
        }
        return event;
    }

    static String mask(String text) {
        if (text == null) {
            return null;
        }
        String masked = text;
        for (Map.Entry<Pattern, String> rule : MASKS) {
            masked = rule.getKey().matcher(masked).replaceAll(rule.getValue());
        }
        return masked;
    }

    private static void scrubRequest(Request request) {
        if (request == null) {
            return;
        }
        request.setData(null);
        request.setCookies(null);
        request.setQueryString(null);
        request.setEnvs(null);
        if (request.getHeaders() != null) {
            request.getHeaders().keySet().removeIf(name -> !SAFE_HEADERS.contains(name.toLowerCase(Locale.ROOT)));
        }
    }

    private static void scrubMessage(Message message) {
        if (message == null) {
            return;
        }
        message.setMessage(mask(message.getMessage()));
        message.setFormatted(mask(message.getFormatted()));
        message.setParams(null);
    }
}
