package com.finance.api.auth;

import com.finance.api.config.TimeConfig;
import com.finance.api.monitoring.HealthchecksPinger;
import java.time.Clock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Apaga as sessões de login expiradas uma vez por dia (ADR 0018). A limpeza do
 * próprio Spring Session roda a cada minuto e acordaria o Neon o tempo todo; por
 * isso ela fica desligada ({@code spring.session.jdbc.cleanup-cron: "-"}).
 *
 * <ul>
 *   <li>00:20 em São Paulo (ADR 0009), depois das outras rotinas diárias.
 *   <li>Também na subida (ADR 0022): se o container estava fora do ar no
 *       horário, a limpeza acontece quando ele voltar.
 *   <li>Um único {@code DELETE}: pega uma conexão do pool e devolve na hora; o
 *       pool esvazia sozinho depois ({@code minimum-idle: 0}).
 *   <li>"Agora" vem do {@link Clock} injetado, para o teste fixar o instante.
 *   <li>Ao terminar, avisa o check {@code finance-sessoes} do Healthchecks.io (ADR 0023).
 * </ul>
 *
 * <p>Sessão expirada já não vale mesmo antes de apagada (o Spring Session a
 * recusa na leitura). A limpeza só evita que a tabela cresça.
 */
@Component
public class SessionCleanupJob {

    private static final Logger log = LoggerFactory.getLogger(SessionCleanupJob.class);

    // Tabela de V10__spring_session.sql. Os atributos saem junto (ON DELETE CASCADE).
    private static final String DELETE_EXPIRED = "DELETE FROM spring_session WHERE expiry_time < ?";

    static final String HEALTHCHECK = "finance-sessoes";

    private final JdbcTemplate jdbc;
    private final Clock clock;
    private final HealthchecksPinger healthchecks;

    public SessionCleanupJob(JdbcTemplate jdbc, Clock clock, HealthchecksPinger healthchecks) {
        this.jdbc = jdbc;
        this.clock = clock;
        this.healthchecks = healthchecks;
    }

    /**
     * Na subida a limpeza é opcional: se o banco oscilar, só loga. Exceção num
     * listener de {@code ApplicationReadyEvent} derrubaria o app inteiro; a
     * rotina das 00:20 tenta de novo.
     */
    @EventListener(ApplicationReadyEvent.class)
    public void deleteExpiredSessionsOnStartup() {
        try {
            deleteExpiredSessions();
        } catch (DataAccessException e) {
            log.warn("Limpeza de sessões na subida falhou; fica para a rotina diária", e);
        }
    }

    @Scheduled(cron = "0 20 0 * * *", zone = TimeConfig.ZONE_ID)
    public void deleteExpiredSessions() {
        healthchecks.run(HEALTHCHECK, () -> {
            int deleted = jdbc.update(DELETE_EXPIRED, clock.millis());
            log.info("Limpeza de sessões: {} expirada(s) apagada(s)", deleted);
        });
    }
}
