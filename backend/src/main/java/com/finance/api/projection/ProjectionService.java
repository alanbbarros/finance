package com.finance.api.projection;

import com.finance.api.balance.CashBalanceRepository;
import com.finance.api.budget.BudgetPlanRepository;
import com.finance.api.budget.dto.BudgetPlanDto;
import com.finance.api.card.CardBillingService;
import com.finance.api.card.CardRepository;
import com.finance.api.card.dto.CardDto;
import com.finance.api.debt.DebtRepository;
import com.finance.api.debt.dto.DebtDto;
import com.finance.api.projection.ProjectionCalculator.Inputs;
import com.finance.api.projection.dto.ProjectionDto;
import com.finance.api.transaction.TransactionRepository;
import com.finance.api.transaction.dto.TransactionDto;
import java.time.Clock;
import java.time.LocalDate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Monta a projeção da Visão a partir dos mesmos dados que a API entrega ao
 * front (lançamentos, cartões, dívidas, orçamentos e saldo-base), para o
 * resultado ser o mesmo que a tela calculava.
 */
@Service
public class ProjectionService {

    private final TransactionRepository transactionRepository;
    private final CardRepository cardRepository;
    private final CardBillingService billingService;
    private final DebtRepository debtRepository;
    private final BudgetPlanRepository budgetPlanRepository;
    private final CashBalanceRepository cashBalanceRepository;
    private final Clock clock;

    public ProjectionService(
            TransactionRepository transactionRepository,
            CardRepository cardRepository,
            CardBillingService billingService,
            DebtRepository debtRepository,
            BudgetPlanRepository budgetPlanRepository,
            CashBalanceRepository cashBalanceRepository,
            Clock clock) {
        this.transactionRepository = transactionRepository;
        this.cardRepository = cardRepository;
        this.billingService = billingService;
        this.debtRepository = debtRepository;
        this.budgetPlanRepository = budgetPlanRepository;
        this.cashBalanceRepository = cashBalanceRepository;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public ProjectionDto project(int days) {
        LocalDate today = LocalDate.now(clock);
        Inputs inputs = new Inputs(
                today,
                cashBalanceRepository.find().orElse(null),
                transactionRepository.findAllBy(TransactionRepository.DEFAULT_SORT).stream()
                        .map(TransactionDto::from)
                        .toList(),
                cardRepository.findAll().stream()
                        .map(card -> CardDto.from(card, billingService, today))
                        .toList(),
                debtRepository.findAll().stream().map(DebtDto::from).toList(),
                budgetPlanRepository.findAll().stream().map(BudgetPlanDto::from).toList());
        return ProjectionCalculator.compute(inputs, days);
    }
}
