package com.finance.api.debt;

import com.finance.api.card.Card;
import com.finance.api.card.CardBillingService;
import com.finance.api.card.CardRepository;
import com.finance.api.common.NotFoundException;
import com.finance.api.debt.dto.DebtAdvanceRequest;
import com.finance.api.debt.dto.DebtDto;
import com.finance.api.debt.dto.DebtInstallmentDto;
import com.finance.api.debt.dto.DebtRequest;
import com.finance.api.transaction.Transaction;
import com.finance.api.transaction.TransactionRepository;
import jakarta.validation.Valid;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.util.Comparator;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/debts")
public class DebtController {

    private final DebtRepository repository;
    private final DebtInstallmentRepository installmentRepository;
    private final CardRepository cardRepository;
    private final TransactionRepository transactionRepository;
    private final CardBillingService billingService;
    private final Clock clock;

    public DebtController(
            DebtRepository repository,
            DebtInstallmentRepository installmentRepository,
            CardRepository cardRepository,
            TransactionRepository transactionRepository,
            CardBillingService billingService,
            Clock clock) {
        this.repository = repository;
        this.installmentRepository = installmentRepository;
        this.cardRepository = cardRepository;
        this.transactionRepository = transactionRepository;
        this.billingService = billingService;
        this.clock = clock;
    }

    @GetMapping
    @Transactional(readOnly = true)
    public List<DebtDto> list() {
        return repository.findAll().stream().map(DebtDto::from).toList();
    }

    @GetMapping("/{id}")
    @Transactional(readOnly = true)
    public DebtDto get(@PathVariable UUID id) {
        return DebtDto.from(find(id));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public DebtDto create(@Valid @RequestBody DebtRequest body) {
        Debt debt = new Debt();
        apply(debt, body);
        Debt saved = repository.save(debt);
        createInstallments(saved);
        refreshAggregates(saved);
        return DebtDto.from(repository.save(saved));
    }

    @PutMapping("/{id}")
    @Transactional
    public DebtDto update(@PathVariable UUID id, @Valid @RequestBody DebtRequest body) {
        Debt debt = findForUpdate(id);
        int oldTotalInstallments = debt.getTotalInstallments();
        BigDecimal oldMonthlyAmount = debt.getMonthlyAmount();
        LocalDate oldNextDueDate = debt.getNextDueDate();
        apply(debt, body);
        if (debt.getInstallments().isEmpty()) {
            createInstallments(debt);
        } else if (installmentStructureChanged(debt, oldTotalInstallments, oldMonthlyAmount, oldNextDueDate)) {
            rebuildPendingInstallments(debt);
        }
        refreshAggregates(debt);
        return DebtDto.from(repository.save(debt));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void delete(@PathVariable UUID id) {
        repository.delete(findForUpdate(id));
    }

    @GetMapping("/{id}/installments")
    @Transactional(readOnly = true)
    public List<DebtInstallmentDto> installments(@PathVariable UUID id) {
        return installmentRepository.findByDebtOrderBySequenceNoAsc(find(id)).stream()
                .map(DebtInstallmentDto::from)
                .toList();
    }

    @PostMapping("/{id}/pay-next")
    @Transactional
    public DebtDto payNext(@PathVariable UUID id) {
        Debt debt = findForUpdate(id);
        DebtInstallment next = debt.getInstallments().stream()
                .filter(i -> "pending".equals(i.getStatus()))
                .findFirst()
                .orElseThrow(() -> new IllegalArgumentException("Debt has no pending installments"));
        payInstallment(debt, next);
        refreshAggregates(debt);
        return DebtDto.from(repository.save(debt));
    }

    @PostMapping("/{id}/pay-installment")
    @Transactional
    public DebtDto payInstallmentLegacy(@PathVariable UUID id) {
        return payNext(id);
    }

    @PostMapping("/{id}/installments/{seq}/pay")
    @Transactional
    public DebtDto payInstallmentBySequence(@PathVariable UUID id, @PathVariable int seq) {
        Debt debt = findForUpdate(id);
        DebtInstallment installment = installmentRepository
                .findByDebtAndSequenceNo(debt, seq)
                .orElseThrow(() -> new NotFoundException("Installment not found: " + seq));
        payInstallment(debt, installment);
        refreshAggregates(debt);
        return DebtDto.from(repository.save(debt));
    }

    @PostMapping("/{id}/advance")
    @Transactional
    public DebtDto advance(@PathVariable UUID id, @Valid @RequestBody DebtAdvanceRequest body) {
        Debt debt = findForUpdate(id);
        if (debt.isSettlement()) {
            throw new IllegalArgumentException("Parcelas do acerto devem ser quitadas pelo Acerto.");
        }
        if (body.paidAmount().signum() <= 0) {
            throw new IllegalArgumentException("paidAmount must be positive");
        }
        if (body.date().isAfter(LocalDate.now(clock))) {
            throw new IllegalArgumentException("A data do adiantamento não pode ser futura.");
        }
        List<DebtInstallment> selected = body.installmentIds().stream()
                .map(installmentId -> installmentRepository
                        .findById(installmentId)
                        .orElseThrow(() -> new NotFoundException("Installment not found: " + installmentId)))
                .sorted(Comparator.comparingInt(DebtInstallment::getSequenceNo))
                .toList();
        if (selected.stream().anyMatch(i -> !i.getDebt().getId().equals(debt.getId()))) {
            throw new IllegalArgumentException("All installments must belong to this debt");
        }
        if (selected.stream().anyMatch(i -> !"pending".equals(i.getStatus()))) {
            throw new IllegalArgumentException("Only pending installments can be advanced");
        }
        List<DebtInstallment> pending = debt.getInstallments().stream()
                .filter(i -> "pending".equals(i.getStatus()))
                .sorted(Comparator.comparingInt(DebtInstallment::getSequenceNo))
                .toList();
        if (selected.size() > pending.size()) {
            throw new IllegalArgumentException("Too many installments selected");
        }
        List<DebtInstallment> expected = pending.subList(pending.size() - selected.size(), pending.size());
        Set<UUID> selectedIds = selected.stream().map(DebtInstallment::getId).collect(Collectors.toSet());
        Set<UUID> expectedIds = expected.stream().map(DebtInstallment::getId).collect(Collectors.toSet());
        if (selectedIds.size() != selected.size() || !selectedIds.equals(expectedIds)) {
            throw new IllegalArgumentException("Advance must start with the last pending installment");
        }
        BigDecimal plannedAmount =
                selected.stream().map(DebtInstallment::getPlannedAmount).reduce(BigDecimal.ZERO, BigDecimal::add);
        if (body.paidAmount().compareTo(plannedAmount) > 0) {
            throw new IllegalArgumentException("paidAmount cannot exceed the planned amount");
        }

        Transaction tx = new Transaction();
        tx.setDebtPayment(true);
        tx.setAmount(body.paidAmount().negate());
        tx.setDate(body.date());
        tx.setCategory(debt.getCategory());
        int firstSequence = selected.get(0).getSequenceNo();
        int lastSequence = selected.get(selected.size() - 1).getSequenceNo();
        tx.setLabel("Adiantamento parcelas " + firstSequence + "-" + lastSequence + " - " + debt.getLabel());
        tx.setStatus("done");
        tx.setCard(openCard(debt, body.date()));
        Transaction savedTx = transactionRepository.save(tx);

        for (int i = 0; i < selected.size(); i++) {
            DebtInstallment installment = selected.get(i);
            installment.setStatus("advanced");
            installment.setPaidAt(body.date());
            installment.setPaidAmount(i == 0 ? body.paidAmount() : BigDecimal.ZERO);
            installment.setTransaction(savedTx);
        }
        refreshAggregates(debt);
        return DebtDto.from(repository.save(debt));
    }

    private Debt find(UUID id) {
        return repository.findById(id).orElseThrow(() -> new NotFoundException("Debt not found: " + id));
    }

    private Debt findForUpdate(UUID id) {
        return repository.findForUpdateById(id).orElseThrow(() -> new NotFoundException("Debt not found: " + id));
    }

    private void apply(Debt debt, DebtRequest body) {
        if (body.paidInstallments() >= body.totalInstallments()) {
            throw new IllegalArgumentException("paidInstallments must be lower than totalInstallments");
        }
        if (body.payrollDeducted() && body.settlement()) {
            throw new IllegalArgumentException("Debt cannot be payroll-deducted and settlement at the same time");
        }
        debt.setLabel(body.label());
        debt.setCreditor(body.creditor());
        if (body.totalAmount().signum() <= 0 || body.monthlyAmount().signum() <= 0) {
            throw new IllegalArgumentException("Debt amounts must be positive");
        }
        if (body.originalAmount() != null) {
            debt.setOriginalAmount(body.originalAmount());
        } else if (debt.getOriginalAmount() == null) {
            debt.setOriginalAmount(body.totalAmount());
        }
        debt.setTotalAmount(body.totalAmount());
        debt.setTotalInstallments(body.totalInstallments());
        debt.setPaidInstallments(body.paidInstallments());
        debt.setMonthlyAmount(body.monthlyAmount());
        debt.setNextDueDate(body.nextDueDate());
        debt.setCategory(body.category());
        debt.setPriority(body.priority());
        debt.setPayrollDeducted(body.payrollDeducted());
        debt.setSettlement(body.settlement());
        if (body.cardId() == null) {
            debt.setCard(null);
        } else {
            Card card = cardRepository
                    .findById(body.cardId())
                    .orElseThrow(() -> new NotFoundException("Card not found: " + body.cardId()));
            debt.setCard(card);
        }
    }

    private void createInstallments(Debt debt) {
        debt.getInstallments().clear();
        int firstPendingSequence = debt.getPaidInstallments() + 1;
        for (int i = 1; i <= debt.getTotalInstallments(); i++) {
            DebtInstallment installment = new DebtInstallment();
            installment.setDebt(debt);
            installment.setSequenceNo(i);
            installment.setDueDate(debt.getNextDueDate().plusMonths(i - firstPendingSequence));
            installment.setPlannedAmount(debt.getMonthlyAmount());
            installment.setStatus(i <= debt.getPaidInstallments() ? "paid" : "pending");
            if (i <= debt.getPaidInstallments()) {
                installment.setPaidAmount(debt.getMonthlyAmount());
            }
            debt.getInstallments().add(installment);
        }
    }

    private boolean installmentStructureChanged(
            Debt debt, int oldTotalInstallments, BigDecimal oldMonthlyAmount, LocalDate oldNextDueDate) {
        return oldTotalInstallments != debt.getTotalInstallments()
                || oldMonthlyAmount.compareTo(debt.getMonthlyAmount()) != 0
                || !oldNextDueDate.equals(debt.getNextDueDate());
    }

    private void rebuildPendingInstallments(Debt debt) {
        boolean completedOutsideNewPlan = debt.getInstallments().stream()
                .anyMatch(i -> !"pending".equals(i.getStatus()) && i.getSequenceNo() > debt.getTotalInstallments());
        if (completedOutsideNewPlan) {
            throw new IllegalArgumentException("Cannot reduce totalInstallments below completed installments");
        }

        debt.getInstallments().removeIf(i -> "pending".equals(i.getStatus()));
        int pendingOffset = 0;
        for (int i = 1; i <= debt.getTotalInstallments(); i++) {
            final int sequence = i;
            boolean alreadyCompleted =
                    debt.getInstallments().stream().anyMatch(existing -> existing.getSequenceNo() == sequence);
            if (alreadyCompleted) {
                continue;
            }
            DebtInstallment installment = new DebtInstallment();
            installment.setDebt(debt);
            installment.setSequenceNo(sequence);
            installment.setDueDate(debt.getNextDueDate().plusMonths(pendingOffset++));
            installment.setPlannedAmount(debt.getMonthlyAmount());
            installment.setStatus("pending");
            debt.getInstallments().add(installment);
        }
        debt.getInstallments().sort(java.util.Comparator.comparingInt(DebtInstallment::getSequenceNo));
    }

    private void payInstallment(Debt debt, DebtInstallment installment) {
        if (!"pending".equals(installment.getStatus())) {
            throw new IllegalArgumentException("Installment is not pending");
        }
        if (debt.isSettlement()) {
            throw new IllegalArgumentException("Parcela de divida do acerto: use a confirmacao do acerto mensal");
        }

        installment.setStatus("paid");
        installment.setPaidAmount(installment.getPlannedAmount());
        LocalDate today = LocalDate.now(clock);
        installment.setPaidAt(today);

        // Consignado: desconta direto do salario, nao existe evento de caixa.
        if (!debt.isPayrollDeducted()) {
            Transaction tx = new Transaction();
            tx.setDebtPayment(true);
            tx.setDate(today);
            tx.setAmount(installment.getPlannedAmount().negate());
            tx.setCategory(debt.getCategory());
            tx.setLabel("Parcela " + installment.getSequenceNo() + "/" + debt.getTotalInstallments() + " - "
                    + debt.getLabel());
            tx.setStatus("done");
            tx.setCard(openCard(debt, today));
            installment.setTransaction(transactionRepository.save(tx));
        }
    }

    /**
     * Cartão em que a parcela entra, travado como nos lançamentos. Fatura já paga ou histórica não recebe nada: a
     * parcela sumiria da conta, porque o valor daquela fatura não muda mais.
     */
    private Card openCard(Debt debt, LocalDate date) {
        if (debt.getCard() == null) {
            return null;
        }
        UUID cardId = debt.getCard().getId();
        Card card = cardRepository
                .findForUpdate(cardId)
                .orElseThrow(() -> new NotFoundException("Card not found: " + cardId));
        if (billingService.isProtected(card, billingService.currentCycle(card, date))) {
            throw new IllegalArgumentException(
                    "Nesta data a parcela entraria em uma fatura já paga. Escolha uma data da fatura aberta.");
        }
        return card;
    }

    private void refreshAggregates(Debt debt) {
        DebtAggregates.refresh(debt);
    }
}
