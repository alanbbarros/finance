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
import java.time.Clock;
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
    private final Clock clock;

    public TransactionController(
            TransactionRepository repository,
            CardRepository cardRepository,
            SettlementItemRepository settlementItemRepository,
            CardBillingService billingService,
            Clock clock) {
        this.repository = repository;
        this.cardRepository = cardRepository;
        this.settlementItemRepository = settlementItemRepository;
        this.billingService = billingService;
        this.clock = clock;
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
        ensureNotDoneInTheFuture(body);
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
        ensureNotDoneInTheFuture(body);
        if (tx.getRecurring() != null && changesOccurrence(tx, body)) tx.setRecurringCustomized(true);
        apply(tx, body, card);
        return TransactionDto.from(repository.save(tx));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void delete(@PathVariable UUID id) {
        Transaction tx = findForMutation(id);
        ensureEditable(tx, tx.getCard() == null ? null : lockCard(tx.getCard().getId()));
        // Excluir uma ocorrência pula o mês; sem isso a rotina diária a recriaria.
        if (tx.getRecurring() != null && tx.getRecurringCompetence() != null) {
            tx.getRecurring().getSkippedCompetences().add(tx.getRecurringCompetence());
        }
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
        // Pago ou recebido antes da data: o dinheiro se moveu hoje. Com a data no
        // futuro, o valor sairia dos previstos sem entrar no saldo. Compra no
        // cartão mantém a data, que decide a fatura.
        LocalDate today = LocalDate.now(clock);
        if (tx.getCard() == null && tx.getDate().isAfter(today)) tx.setDate(today);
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

    /** Dinheiro que já se moveu não tem data futura: ficaria fora do saldo e dos previstos ao mesmo tempo. */
    private void ensureNotDoneInTheFuture(TransactionRequest body) {
        if (body.cardId() == null && "done".equals(body.status()) && body.date().isAfter(LocalDate.now(clock))) {
            throw new IllegalArgumentException(
                    "Lançamento realizado não pode ter data futura. Use a data em que o dinheiro se moveu ou deixe como agendado.");
        }
    }

    /** Mudar só o status (realizado/agendado) não é uma exceção à regra. */
    private boolean changesOccurrence(Transaction tx, TransactionRequest body) {
        UUID cardId = tx.getCard() == null ? null : tx.getCard().getId();
        return !tx.getDate().equals(body.date())
                || tx.getAmount().compareTo(body.amount()) != 0
                || !tx.getCategory().equals(body.category())
                || !tx.getLabel().equals(body.label())
                || tx.isThirdParty() != body.thirdPartyFlag()
                || !Objects.equals(cardId, body.cardId());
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
