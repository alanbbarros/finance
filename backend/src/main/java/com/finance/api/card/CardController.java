package com.finance.api.card;

import com.finance.api.card.dto.AddPurchaseRequest;
import com.finance.api.card.dto.CardDto;
import com.finance.api.card.dto.CardInstallmentDto;
import com.finance.api.card.dto.CardInvoiceDto;
import com.finance.api.card.dto.CardRequest;
import com.finance.api.common.NotFoundException;
import com.finance.api.debt.DebtRepository;
import com.finance.api.recurring.RecurringTransactionRepository;
import com.finance.api.transaction.dto.TransactionDto;
import jakarta.validation.Valid;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Clock;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/cards")
public class CardController {

    private final CardRepository repository;
    private final CardBillingService billingService;
    private final CardPaymentService paymentService;
    private final DebtRepository debtRepository;
    private final RecurringTransactionRepository recurringRepository;
    private final Clock clock;

    public CardController(
            CardRepository repository,
            CardBillingService billingService,
            CardPaymentService paymentService,
            DebtRepository debtRepository,
            RecurringTransactionRepository recurringRepository,
            Clock clock) {
        this.repository = repository;
        this.billingService = billingService;
        this.paymentService = paymentService;
        this.debtRepository = debtRepository;
        this.recurringRepository = recurringRepository;
        this.clock = clock;
    }

    @GetMapping
    @Transactional(readOnly = true)
    public List<CardDto> list() {
        return repository.findAll().stream()
                .map(card -> CardDto.from(card, billingService, today()))
                .toList();
    }

    @GetMapping("/{id}")
    @Transactional(readOnly = true)
    public CardDto get(@PathVariable UUID id) {
        return CardDto.from(find(id), billingService, today());
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public CardDto create(@Valid @RequestBody CardRequest body) {
        Card card = new Card();
        apply(card, body);
        return CardDto.from(repository.save(card), billingService, today());
    }

    @PutMapping("/{id}")
    @Transactional
    public CardDto update(@PathVariable UUID id, @Valid @RequestBody CardRequest body) {
        Card card = findForUpdate(id);
        if ((card.getCloseDay() != body.closeDay() || card.getInvoiceDue() != body.invoiceDue())
                && !billingService.canChangeCycle(card)) {
            throw new IllegalArgumentException(
                    "Cartões com histórico financeiro mantêm o fechamento e o vencimento registrados.");
        }
        apply(card, body);
        return CardDto.from(repository.save(card), billingService, today());
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void delete(@PathVariable UUID id) {
        Card card = findForUpdate(id);
        if (!billingService.canChangeCycle(card)
                || debtRepository.existsByCard(card)
                || recurringRepository.existsByCard(card)) {
            throw new IllegalArgumentException("Este cartão tem histórico ou vínculos financeiros e deve ser mantido.");
        }
        repository.delete(card);
    }

    @PostMapping("/{id}/mark-paid")
    public CardDto markPaid(@PathVariable UUID id, @RequestParam(required = false) LocalDate closeDate) {
        LocalDate today = today();
        Card card = closeDate == null
                ? paymentService.payLastClosedInvoice(id, today)
                : paymentService.payInvoice(id, today, closeDate);
        return CardDto.from(card, billingService, today());
    }

    @GetMapping("/{id}/invoice")
    @Transactional(readOnly = true)
    public CardInvoiceDto invoice(@PathVariable UUID id, @RequestParam(required = false) LocalDate ref) {
        Card card = find(id);
        BillingCycle cycle = billingService.currentCycle(card, ref == null ? today() : ref);
        return CardInvoiceDto.from(
                cycle,
                billingService.computeBill(card, cycle),
                billingService.invoiceTransactions(card, cycle).stream()
                        .map(TransactionDto::from)
                        .toList(),
                billingService.installmentsInCycle(card, cycle).stream()
                        .map(CardInstallmentDto::from)
                        .toList());
    }

    @PostMapping("/{id}/purchases")
    @Transactional
    public CardDto addPurchase(@PathVariable UUID id, @Valid @RequestBody AddPurchaseRequest body) {
        Card card = findForUpdate(id);
        BillingCycle first = firstInstallmentCycle(card, body);
        BigDecimal monthly = body.total().divide(BigDecimal.valueOf(body.installments()), 2, RoundingMode.HALF_UP);
        CardInstallment installment = new CardInstallment();
        installment.setCard(card);
        installment.setLabel(body.label());
        installment.setRemaining(body.installments());
        installment.setFirstCloseDate(first.closeDate());
        installment.setInstallmentCount(body.installments());
        installment.setMonthly(monthly);
        installment.setSort(card.getInstallments().size());
        card.getInstallments().add(installment);
        return CardDto.from(repository.save(card), billingService, today());
    }

    /**
     * Com a data da compra, a primeira parcela cai na fatura daquela data (até o
     * fechamento, a do mês; depois, a seguinte) e nenhuma parcela pode cair numa
     * fatura já paga ou histórica. Sem data, vale hoje e, se a fatura atual já foi
     * paga, a compra começa na próxima.
     */
    private BillingCycle firstInstallmentCycle(Card card, AddPurchaseRequest body) {
        if (body.date() == null) {
            LocalDate today = today();
            BillingCycle current = billingService.currentCycle(card, today);
            return billingService.isPaid(card, current) ? billingService.nextCycle(card, today) : current;
        }
        BillingCycle first = billingService.currentCycle(card, body.date());
        boolean hitsProtectedInvoice = billingService.installmentCycles(card, first, body.installments()).stream()
                .anyMatch(cycle -> billingService.isProtected(card, cycle));
        if (hitsProtectedInvoice) {
            throw new IllegalArgumentException("A compra cairia numa fatura já fechada e registrada.");
        }
        return first;
    }

    private Card find(UUID id) {
        return repository.findById(id).orElseThrow(() -> new NotFoundException("Card not found: " + id));
    }

    private Card findForUpdate(UUID id) {
        return repository.findForUpdate(id).orElseThrow(() -> new NotFoundException("Card not found: " + id));
    }

    private void apply(Card card, CardRequest body) {
        card.setName(body.name());
        card.setColor(body.color());
        card.setLast4(body.last4());
        card.setBrand(body.brand());
        card.setCreditLimit(body.creditLimit());
        card.setInvoiceDue(body.invoiceDue());
        card.setCloseDay(body.closeDay());
    }

    private LocalDate today() {
        return LocalDate.now(clock);
    }
}
