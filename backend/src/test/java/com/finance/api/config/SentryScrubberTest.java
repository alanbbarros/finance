package com.finance.api.config;

import static org.assertj.core.api.Assertions.assertThat;

import io.sentry.Breadcrumb;
import io.sentry.Hint;
import io.sentry.SentryEvent;
import io.sentry.protocol.Message;
import io.sentry.protocol.Request;
import io.sentry.protocol.SentryException;
import io.sentry.protocol.User;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** Nada de valor financeiro nem dado pessoal sai para o Sentry (ADR 0023). */
class SentryScrubberTest {

    private final SentryScrubber scrubber = new SentryScrubber();

    @Test
    void masksAmountsEmailsAndCpfInErrorTexts() {
        SentryException exception = new SentryException();
        exception.setValue("Saldo 1.234,56 menor que 2000.00 para ana@exemplo.com, CPF 123.456.789-09");
        Message message = new Message();
        message.setFormatted("Falha ao lançar -45,90 na fatura");
        message.setParams(List.of("-45,90"));
        Breadcrumb breadcrumb = new Breadcrumb();
        breadcrumb.setMessage("POST /api/transactions valor 10.50");
        breadcrumb.setData("body", "{\"amount\":10.50}");
        SentryEvent event = new SentryEvent();
        event.setExceptions(List.of(exception));
        event.setMessage(message);
        event.setBreadcrumbs(List.of(breadcrumb));

        SentryEvent sent = scrubber.execute(event, new Hint());

        assertThat(sent.getExceptions().getFirst().getValue())
                .isEqualTo("Saldo [valor] menor que [valor] para [email], CPF [cpf]");
        assertThat(sent.getMessage().getFormatted()).isEqualTo("Falha ao lançar [valor] na fatura");
        assertThat(sent.getMessage().getParams()).isNull();
        assertThat(sent.getBreadcrumbs().getFirst().getMessage()).isEqualTo("POST /api/transactions valor [valor]");
        assertThat(sent.getBreadcrumbs().getFirst().getData()).isEmpty();
    }

    @Test
    void dropsRequestBodyCookiesQueryAndUser() {
        Request request = new Request();
        request.setUrl("https://finance.example/api/transactions");
        request.setData("{\"amount\":99.90}");
        request.setCookies("SESSION=abc");
        request.setQueryString("month=2026-12");
        request.setHeaders(
                new HashMap<>(Map.of("User-Agent", "Firefox", "Cookie", "SESSION=abc", "X-XSRF-TOKEN", "t")));
        User user = new User();
        user.setEmail("ana@exemplo.com");
        SentryEvent event = new SentryEvent();
        event.setRequest(request);
        event.setUser(user);

        SentryEvent sent = scrubber.execute(event, new Hint());

        assertThat(sent.getUser()).isNull();
        assertThat(sent.getRequest().getUrl()).isEqualTo("https://finance.example/api/transactions");
        assertThat(sent.getRequest().getData()).isNull();
        assertThat(sent.getRequest().getCookies()).isNull();
        assertThat(sent.getRequest().getQueryString()).isNull();
        assertThat(sent.getRequest().getHeaders()).containsOnlyKeys("User-Agent");
    }

    @Test
    void keepsIdsDatesAndAddressesReadable() {
        assertThat(SentryScrubber.mask("Recorrência 42 em 2026-12-15 não encontrada"))
                .isEqualTo("Recorrência 42 em 2026-12-15 não encontrada");
        assertThat(SentryScrubber.mask("vencimento 15.12.2026 via 192.168.10.20"))
                .isEqualTo("vencimento 15.12.2026 via 192.168.10.20");
    }

    @Test
    void masksPostgresConstraintDetails() {
        assertThat(SentryScrubber.mask("Detail: Key (description, amount)=(Mercado X, 10.50) already exists."))
                .isEqualTo("Detail: Key (description, amount)=([dado]) already exists.");
        assertThat(SentryScrubber.mask("ERROR: new row violates check constraint \"amount_positive\"\n"
                        + "  Detail: Failing row contains (7, Mercado X (centro), 1050, null)."))
                .isEqualTo("ERROR: new row violates check constraint \"amount_positive\"\n"
                        + "  Detail: Failing row contains ([dado]).");
    }
}
