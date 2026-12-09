package com.finance.api.debt;

import java.time.LocalDate;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Dividas consignadas (desconto em folha) dao baixa sozinhas quando a parcela
 * vence: o valor nunca passa pela conta, entao nao ha evento de caixa a criar.
 */
@Service
public class PayrollDebtService {

    private final DebtRepository debtRepository;

    public PayrollDebtService(DebtRepository debtRepository) {
        this.debtRepository = debtRepository;
    }

    @EventListener(ApplicationReadyEvent.class)
    @Scheduled(cron = "0 10 0 * * *")
    @Transactional
    public void settleDueInstallments() {
        settleDueInstallments(LocalDate.now());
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
