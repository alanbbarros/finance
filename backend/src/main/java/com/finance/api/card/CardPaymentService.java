package com.finance.api.card;

import com.finance.api.common.NotFoundException;
import com.finance.api.transaction.Transaction;
import com.finance.api.transaction.TransactionRepository;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Pagar fatura e um evento de caixa: as compras no cartao nao saem da conta
 * quando acontecem, e sim quando a fatura fechada e quitada. Aqui o pagamento
 * gera o lancamento de caixa (sem card_id, para nao entrar no proprio ciclo)
 * e baixa as parcelas e as compras agendadas do ciclo escolhido.
 */
@Service
public class CardPaymentService {

    private final CardRepository cardRepository;
    private final CardBillingService billingService;
    private final TransactionRepository transactionRepository;

    public CardPaymentService(
            CardRepository cardRepository,
            CardBillingService billingService,
            TransactionRepository transactionRepository) {
        this.cardRepository = cardRepository;
        this.billingService = billingService;
        this.transactionRepository = transactionRepository;
    }

    @Transactional
    public Card payLastClosedInvoice(UUID cardId, LocalDate today) {
        return payInvoice(cardId, today, null);
    }

    @Transactional
    public Card payInvoice(UUID cardId, LocalDate today, LocalDate closeDate) {
        Card card = cardRepository
                .findForUpdate(cardId)
                .orElseThrow(() -> new NotFoundException("Card not found: " + cardId));
        BillingCycle closed = closeDate == null
                ? billingService.lastClosedCycle(card, today)
                : billingService.currentCycle(card, closeDate);
        if (closed.closeDate().isAfter(today)
                || (closeDate != null && !closed.closeDate().equals(closeDate))) {
            throw new IllegalArgumentException("Selecione uma fatura fechada.");
        }
        if (billingService.isPaid(card, closed)) {
            return card;
        }
        if (billingService.isLegacyUnverified(card, closed.closeDate())) {
            throw new IllegalArgumentException(
                    "Fatura histórica sem confirmação. Confira o extrato antes de registrar uma baixa.");
        }

        BigDecimal bill = billingService.computeBill(card, closed);
        card.getPaidInvoices().put(closed.closeDate(), bill);
        billingService.installmentsInCycle(card, closed).forEach(installment -> {
            if (installment.getRemaining() > 0) {
                installment.setRemaining(installment.getRemaining() - 1);
            }
        });

        // Compra agendada que entrou no valor pago aconteceu: depois da baixa ela não pode mais ser confirmada à mão.
        billingService.invoiceTransactions(card, closed).stream()
                .filter(purchase -> "scheduled".equals(purchase.getStatus())
                        && purchase.getAmount().signum() < 0)
                .forEach(purchase -> purchase.setStatus("done"));

        if (bill.signum() > 0) {
            Transaction payment = new Transaction();
            payment.setDate(today);
            payment.setAmount(bill.negate());
            payment.setCategory("cartao");
            payment.setLabel("Pagamento fatura " + card.getName());
            payment.setStatus("done");
            payment.setType(Transaction.TYPE_INVOICE_PAYMENT);
            transactionRepository.save(payment);
        }

        return cardRepository.save(card);
    }
}
