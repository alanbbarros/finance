package com.finance.api.debt;

import com.finance.api.config.TimeConfig;
import com.finance.api.monitoring.HealthchecksPinger;
import java.time.Clock;
import java.time.LocalDate;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Dividas consignadas (desconto em folha) dao baixa sozinhas quando a parcela
 * vence: o valor nunca passa pela conta, entao nao ha evento de caixa a criar.
 *
 * <p>A rotina diaria avisa o check {@code finance-consignado} do Healthchecks.io
 * depois do commit (ADR 0023).
 */
@Service
public class PayrollDebtService {

    static final String HEALTHCHECK = "finance-consignado";

    private final DebtRepository debtRepository;
    private final Clock clock;
    private final HealthchecksPinger healthchecks;

    public PayrollDebtService(DebtRepository debtRepository, Clock clock, HealthchecksPinger healthchecks) {
        this.debtRepository = debtRepository;
        this.clock = clock;
        this.healthchecks = healthchecks;
    }

    @EventListener(ApplicationReadyEvent.class)
    @Scheduled(cron = "0 10 0 * * *", zone = TimeConfig.ZONE_ID)
    @Transactional
    public void settleDueInstallments() {
        healthchecks.run(HEALTHCHECK, () -> settleDueInstallments(LocalDate.now(clock)));
    }

    @Transactional
    public void settleDueInstallments(LocalDate today) {
        debtRepository.findByPayrollDeductedTrue().forEach(debt -> {
            boolean changed = false;
            for (DebtInstallment installment : debt.getInstallments()) {
                if ("pending".equals(installment.getStatus())
                        && !installment.getDueDate().isAfter(today)) {
                    installment.setStatus("paid");
                    installment.setPaidAmount(installment.getPlannedAmount());
                    installment.setPaidAt(installment.getDueDate());
                    changed = true;
                }
            }
            if (changed) {
                DebtAggregates.refresh(debt);
                debtRepository.save(debt);
            }
        });
    }
}
