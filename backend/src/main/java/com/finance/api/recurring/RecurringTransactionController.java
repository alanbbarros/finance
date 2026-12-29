package com.finance.api.recurring;

import com.finance.api.card.Card;
import com.finance.api.card.CardRepository;
import com.finance.api.common.NotFoundException;
import com.finance.api.recurring.dto.RecurringTransactionDto;
import com.finance.api.recurring.dto.RecurringTransactionRequest;
import com.finance.api.transaction.TransactionRepository;
import jakarta.validation.Valid;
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
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/recurring-transactions")
public class RecurringTransactionController {

    private final RecurringTransactionRepository repository;
    private final CardRepository cardRepository;
    private final TransactionRepository transactionRepository;
    private final RecurringMaterializationService materializationService;
    private final Clock clock;

    public RecurringTransactionController(
            RecurringTransactionRepository repository,
            CardRepository cardRepository,
            TransactionRepository transactionRepository,
            RecurringMaterializationService materializationService,
            Clock clock) {
        this.repository = repository;
        this.cardRepository = cardRepository;
        this.transactionRepository = transactionRepository;
        this.materializationService = materializationService;
        this.clock = clock;
    }

    @GetMapping
    @Transactional(readOnly = true)
    public List<RecurringTransactionDto> list() {
        return repository.findAll().stream().map(RecurringTransactionDto::from).toList();
    }

    @GetMapping("/{id}")
    @Transactional(readOnly = true)
    public RecurringTransactionDto get(@PathVariable UUID id) {
        return RecurringTransactionDto.from(find(id));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public RecurringTransactionDto create(@Valid @RequestBody RecurringTransactionRequest body) {
        RecurringTransaction recurring = new RecurringTransaction();
        apply(recurring, body);
        RecurringTransaction saved = repository.save(recurring);
        materializationService.refreshFuture(saved);
        return RecurringTransactionDto.from(saved);
    }

    @PutMapping("/{id}")
    @Transactional
    public RecurringTransactionDto update(@PathVariable UUID id, @Valid @RequestBody RecurringTransactionRequest body) {
        RecurringTransaction recurring = find(id);
        int previousDay = recurring.getDayOfMonth();
        apply(recurring, body);
        RecurringTransaction saved = repository.save(recurring);
        materializationService.followNewDay(saved, previousDay);
        materializationService.refreshFuture(saved);
        return RecurringTransactionDto.from(saved);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void delete(@PathVariable UUID id) {
        RecurringTransaction recurring = find(id);
        transactionRepository.deleteByRecurring_IdAndStatusAndDateGreaterThanEqual(
                id, "scheduled", LocalDate.now(clock));
        repository.delete(recurring);
    }

    private RecurringTransaction find(UUID id) {
        return repository
                .findById(id)
                .orElseThrow(() -> new NotFoundException("Recurring transaction not found: " + id));
    }

    private void apply(RecurringTransaction recurring, RecurringTransactionRequest body) {
        validateInstallments(body);
        recurring.setLabel(body.label());
        recurring.setAmount(body.amount());
        recurring.setCategory(body.category());
        recurring.setDayOfMonth(body.dayOfMonth());
        recurring.setStartDate(body.startDate());
        recurring.setEndDate(body.endDate());
        recurring.setCurrentInstallment(body.currentInstallment());
        recurring.setTotalInstallments(body.totalInstallments());
        recurring.setActive(body.active());
        if (body.cardId() == null) {
            recurring.setCard(null);
        } else {
            Card card = cardRepository
                    .findById(body.cardId())
                    .orElseThrow(() -> new NotFoundException("Card not found: " + body.cardId()));
            recurring.setCard(card);
        }
    }

    private void validateInstallments(RecurringTransactionRequest body) {
        boolean hasCurrent = body.currentInstallment() != null;
        boolean hasTotal = body.totalInstallments() != null;
        if (hasCurrent != hasTotal) {
            throw new IllegalArgumentException("currentInstallment and totalInstallments must be informed together");
        }
        if (hasCurrent && body.currentInstallment() > body.totalInstallments()) {
            throw new IllegalArgumentException("currentInstallment cannot be greater than totalInstallments");
        }
    }
}
