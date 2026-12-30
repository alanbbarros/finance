package com.finance.api.config;

import com.finance.api.debt.PayrollDebtService;
import com.finance.api.recurring.RecurringMaterializationService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

/**
 * Roda na subida as rotinas diárias que mexem em dados, para cobrir a madrugada em que o app estava dormindo.
 *
 * <p>Exceção num listener de {@link ApplicationReadyEvent} derruba o app inteiro: um lançamento problemático ou uma
 * oscilação do banco viraria indisponibilidade, em ciclo. Por isso cada rotina falha sozinha, com log de erro (que
 * vai para o Sentry) e aviso no Healthchecks.io, e a da madrugada tenta de novo. O {@code try} fica aqui, e não nos
 * services, para pegar também o erro que só aparece no commit.
 */
@Component
public class StartupJobs {

    private static final Logger log = LoggerFactory.getLogger(StartupJobs.class);

    private final RecurringMaterializationService recurring;
    private final PayrollDebtService payroll;

    public StartupJobs(RecurringMaterializationService recurring, PayrollDebtService payroll) {
        this.recurring = recurring;
        this.payroll = payroll;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void catchUp() {
        run("recorrências", recurring::materializeDaily);
        run("consignado", payroll::settleDueInstallments);
    }

    private void run(String name, Runnable job) {
        try {
            job.run();
        } catch (RuntimeException e) {
            log.error("Rotina de {} falhou na subida; fica para a rotina diária", name, e);
        }
    }
}
