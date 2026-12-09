package com.finance.api.auth;

import com.finance.api.config.TimeConfig;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.session.jdbc.JdbcIndexedSessionRepository;
import org.springframework.stereotype.Component;

/**
 * Apaga as sessões expiradas uma vez por dia (ADR 0018). O Spring Session faria
 * isso a cada minuto, e cada execução acordaria o Neon; por isso o cron dele
 * fica desligado ({@code spring.session.jdbc.cleanup-cron: "-"}).
 *
 * <p>Também roda na subida (ADR 0022): se o container estava fora do ar no
 * horário, a limpeza acontece quando ele voltar. Sessões expiradas não valem
 * mesmo antes de apagadas; a limpeza só evita que a tabela cresça.
 */
@Component
// O Spring Session só existe com servidor web (não nos testes sem servidor).
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
public class SessionCleanupJob {

    private final JdbcIndexedSessionRepository sessions;

    public SessionCleanupJob(JdbcIndexedSessionRepository sessions) {
        this.sessions = sessions;
    }

    @EventListener(ApplicationReadyEvent.class)
    @Scheduled(cron = "0 20 0 * * *", zone = TimeConfig.ZONE_ID)
    public void cleanUpExpiredSessions() {
        sessions.cleanUpExpiredSessions();
    }
}
