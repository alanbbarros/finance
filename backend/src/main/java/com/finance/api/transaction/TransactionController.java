package com.finance.api.transaction;

import com.finance.api.card.Card;
import com.finance.api.card.CardBillingService;
import com.finance.api.card.CardRepository;
import com.finance.api.common.NotFoundException;
import com.finance.api.settlement.SettlementItemRepository;
import com.finance.api.transaction.dto.MarkDoneRequest;
import com.finance.api.transaction.dto.TransactionDto;
import com.finance.api.transaction.dto.TransactionRequest;
import jakarta.validation.Valid;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Stream;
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
@RequestMapping("/transactions")
public class TransactionController {

    private final TransactionRepository repository;
    private final CardRepository cardRepository;
    private final SettlementItemRepository settlementItemRepository;
    private final CardBillingService billingService;

    public TransactionController(
            TransactionRepository repository,
            CardRepository cardRepository,
            SettlementItemRepository settlementItemRepository,
            CardBillingService billingService) {
        this.repository = repository;
        this.cardRepository = cardRepository;
        this.settlementItemRepository = settlementItemRepository;
        this.billingService = billingService;
    }

    @GetMapping
    @Transactional(readOnly = true)
    public List<TransactionDto> list() {
        var settledIds = settlementItemRepository.findSettledTransactionIds();
        return repository.findAllBy(TransactionRepository.DEFAULT_SORT).stream()
                .map(tx -> toDto(tx, settledIds))
                .toList();
    }

    @GetMapping("/{id}")
    @Transactional(readOnly = true)
    public TransactionDto get(@PathVariable UUID id) {
        return toDto(find(id), settlementItemRepository.findSettledTransactionIds());
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public TransactionDto create(@Valid @RequestBody TransactionRequest body) {
        Transaction tx = new Transaction();
        Card card = lockCard(body.cardId());
        ensureInvoiceOpen(card, body.date());
        apply(tx, body, card);
        return TransactionDto.from(repository.save(tx));
    }

    @PutMapping("/{id}")
    @Transactional
    public TransactionDto update(@PathVariable UUID id, @Valid @RequestBody TransactionRequest body) {
        Transaction tx = findForMutation(id);
        UUID previousCardId = tx.getCard() == null ? null : tx.getCard().getId();
        var cards = new HashMap<UUID, Card>();
        Stream.of(previousCardId, body.cardId())
                .filter(Objects::nonNull)
                .distinct()
                .sorted()
                .forEach(cardId -> cards.put(cardId, lockCard(cardId)));
        ensureEditable(tx, cards.get(previousCardId));
        Card card = cards.get(body.cardId());
        ensureInvoiceOpen(card, body.date());
        apply(tx, body, card);
        return TransactionDto.from(repository.save(tx));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void delete(@PathVariable UUID id) {
        Transaction tx = findForMutation(id);
        ensureEditable(tx, tx.getCard() == null ? null : lockCard(tx.getCard().getId()));
        repository.delete(tx);
    }

    @PostMapping("/{id}/mark-done")
    @Transactional
    public TransactionDto markDone(@PathVariable UUID id, @Valid @RequestBody(required = false) MarkDoneRequest body) {
        Transaction tx = findForMutation(id);
        ensureEditable(tx, tx.getCard() == null ? null : lockCard(tx.getCard().getId()));
        if (body != null && body.amount() != null) {
            ensureSameDirection(tx, body.amount());
            tx.setAmount(body.amount());
        }
        tx.setStatus("done");
        return TransactionDto.from(repository.save(tx));
    }

    private Transaction find(UUID id) {
        return repository
                .findWithRelationsById(id)
                .orElseThrow(() -> new NotFoundException("Transaction not found: " + id));
    }

    private Transaction findForMutation(UUID id) {
        return repository.findById(id).orElseThrow(() -> new NotFoundException("Transaction not found: " + id));
    }

    private Card lockCard(UUID id) {
        return id == null
                ? null
                : cardRepository.findForUpdate(id).orElseThrow(() -> new NotFoundException("Card not found: " + id));
    }

    private TransactionDto toDto(Transaction tx, Set<UUID> settledIds) {
        return TransactionDto.from(tx, settledIds, invoiceProtected(tx.getCard(), tx.getDate()));
    }

    private void ensureEditable(Transaction tx, Card card) {
        if (tx.isSystemPayment() || settlementItemRepository.existsByTransaction_Id(tx.getId())) {
            throw new IllegalArgumentException("Este lançamento está vinculado a uma baixa ou a um acerto.");
        }
        ensureInvoiceOpen(card, tx.getDate());
    }

    /** Confirmar com outro valor não pode transformar entrada em saída (nem zerar o lançamento). */
    private void ensureSameDirection(Transaction tx, BigDecimal amount) {
        if (amount.signum() == 0 || amount.signum() != tx.getAmount().signum()) {
            throw new IllegalArgumentException("O valor confirmado precisa ter o mesmo sinal do lançamento.");
        }
    }

    private void ensureInvoiceOpen(Card card, LocalDate date) {
        if (invoiceProtected(card, date)) {
            throw new IllegalArgumentException("A data pertence ao histórico de uma fatura já fechada e registrada.");
        }
    }

    private boolean invoiceProtected(Card card, LocalDate date) {
        if (card == null) return false;
        return billingService.isProtected(card, billingService.currentCycle(card, date));
    }

    private void apply(Transaction tx, TransactionRequest body, Card card) {
        tx.setDate(body.date());
        tx.setAmount(body.amount());
        tx.setCategory(body.category());
        tx.setLabel(body.label());
        tx.setStatus(body.status());
        tx.setThirdParty(body.thirdPartyFlag());
        tx.setCard(card);
    }
}
