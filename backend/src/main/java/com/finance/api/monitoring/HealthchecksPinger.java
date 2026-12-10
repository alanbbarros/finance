package com.finance.api.monitoring;

import java.net.http.HttpClient;
import java.time.Duration;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.core.NestedExceptionUtils;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;

/**
 * Avisa o Healthchecks.io de que uma rotina diária terminou (ADR 0022 e 0023): se o aviso não chega no prazo, o
 * dono recebe um e-mail. Cobre a falha mais silenciosa, a rotina que simplesmente não roda.
 *
 * <ul>
 *   <li>Um check por rotina, pelo slug: {@code {base-url}/{ping-key}/{slug}?create=1}. O {@code create=1} cria o
 *       check no primeiro aviso; falha vai para {@code .../{slug}/fail}.
 *   <li>Rotina dentro de transação: o aviso de sucesso sai só depois do commit. Commit que falha ou transação
 *       desfeita vira {@code /fail}.
 *   <li>Sem {@code /start}: rotina travada já aparece como aviso que não chegou, e cada chamada a mais atrasa a
 *       subida do app (as rotinas também rodam no {@code ApplicationReadyEvent}).
 *   <li>O aviso nunca derruba nem trava a rotina: timeout de 5 s, e erro de rede ou HTTP vira só log de aviso.
 *   <li>A chave é segredo e vai na URL: o log mostra só o slug, nunca a URL nem a mensagem da exceção (que traz a
 *       URL).
 *   <li>Chave vazia = desligado: a rotina roda e nenhuma chamada sai.
 * </ul>
 */
@Component
@EnableConfigurationProperties(HealthchecksProperties.class)
public class HealthchecksPinger {

    private static final Logger log = LoggerFactory.getLogger(HealthchecksPinger.class);

    static final Duration TIMEOUT = Duration.ofSeconds(5);

    private final String pingKey;
    // Null = desligado (chave vazia).
    private final RestClient http;

    @Autowired
    public HealthchecksPinger(HealthchecksProperties properties) {
        this(properties, TIMEOUT);
    }

    /** Para os testes encurtarem o timeout. */
    HealthchecksPinger(HealthchecksProperties properties, Duration timeout) {
        this.pingKey = properties.pingKey();
        if (!properties.enabled()) {
            this.http = null;
            log.info("Healthchecks.io desligado: HEALTHCHECKS_PING_KEY vazia");
            return;
        }
        // RestClient próprio, sem o builder do Boot: nenhuma instrumentação (Sentry, métricas) vê a URL com a chave.
        HttpClient client = HttpClient.newBuilder().connectTimeout(timeout).build();
        JdkClientHttpRequestFactory requestFactory = new JdkClientHttpRequestFactory(client);
        requestFactory.setReadTimeout(timeout);
        this.http = RestClient.builder()
                .baseUrl(properties.baseUrl().toString())
                .requestFactory(requestFactory)
                .build();
    }

    /**
     * Roda a rotina e avisa o check {@code slug} de como ela terminou. A exceção da rotina segue adiante, como se o
     * aviso não existisse.
     */
    public void run(String slug, Runnable job) {
        if (http == null) {
            job.run();
            return;
        }
        try {
            job.run();
        } catch (RuntimeException | Error e) {
            // Só o tipo: a mensagem pode trazer dado do banco.
            ping(slug, "/fail", e.getClass().getName());
            throw e;
        }
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCompletion(int status) {
                    if (status == STATUS_COMMITTED) {
                        ping(slug, "", null);
                    } else {
                        ping(slug, "/fail", "rollback");
                    }
                }
            });
        } else {
            ping(slug, "", null);
        }
    }

    private void ping(String slug, String signal, String body) {
        String check = slug + signal;
        try {
            RestClient.RequestBodySpec request = http.post()
                    .uri(uri -> uri.pathSegment(pingKey, slug)
                            .path(signal)
                            .queryParam("create", 1)
                            .build());
            if (body != null) {
                request = request.contentType(MediaType.TEXT_PLAIN).body(body);
            }
            request.retrieve().toBodilessEntity();
            log.debug("Healthchecks.io: aviso {} enviado", check);
        } catch (RestClientResponseException e) {
            log.warn(
                    "Healthchecks.io: aviso {} recusado (HTTP {})",
                    check,
                    e.getStatusCode().value());
        } catch (RuntimeException e) {
            log.warn(
                    "Healthchecks.io: aviso {} não saiu ({})",
                    check,
                    NestedExceptionUtils.getMostSpecificCause(e).getClass().getSimpleName());
        }
    }
}
