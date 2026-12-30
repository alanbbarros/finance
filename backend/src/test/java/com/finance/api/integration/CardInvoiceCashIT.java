package com.finance.api.integration;

import static org.assertj.core.api.Assertions.assertThat;

import com.finance.api.card.Card;
import com.finance.api.card.CardInstallment;
import com.finance.api.card.CardPaymentService;
import com.finance.api.card.CardRepository;
import com.finance.api.support.PostgresIntegrationTest;
import com.finance.api.transaction.Transaction;
import com.finance.api.transaction.TransactionRepository;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

/** Regra fatura x caixa: compra no cartão só vira saída de caixa quando a fatura fechada é paga. */
class CardInvoiceCashIT extends PostgresIntegrationTest {

    private static final LocalDate CLOSE = LocalDate.of(2026, 6, 8);
    private static final LocalDate TODAY = LocalDate.of(2026, 6, 12);

    @Autowired
    CardRepository cards;

    @Autowired
    TransactionRepository transactions;

    @Autowired
    CardPaymentService payments;

    @Test
    void payingClosedInvoiceCreatesOneCashEventWithPurchasesAndInstallments() {
        Card card = card();
        purchase(card, LocalDate.of(2026, 6, 5), "-100.00"); // ciclo que fechou em 08/06
        purchase(card, LocalDate.of(2026, 6, 10), "-50.00"); // ciclo seguinte, fica de fora

        payments.payInvoice(card.getId(), TODAY, null);
        flushAndClear();

        List<Transaction> cash = cashEvents();
        assertThat(cash).singleElement().satisfies(payment -> {
            assertThat(payment.getAmount()).isEqualByComparingTo("-130.00"); // 100 + parcela de 30
            assertThat(payment.getType()).isEqualTo(Transaction.TYPE_INVOICE_PAYMENT);
            assertThat(payment.getDate()).isEqualTo(TODAY);
        });
        Card reloaded = cards.findById(card.getId()).orElseThrow();
        assertThat(reloaded.getPaidInvoices()).containsKey(CLOSE);
        assertThat(reloaded.getPaidInvoices().get(CLOSE)).isEqualByComparingTo("130.00");
        assertThat(reloaded.getInstallments())
                .singleElement()
                .extracting(CardInstallment::getRemaining)
                .isEqualTo(1);
    }

    @Test
    void payingTheSameInvoiceTwiceDoesNotDuplicateTheCashEvent() {
        Card card = card();
        purchase(card, LocalDate.of(2026, 6, 5), "-100.00");

        payments.payInvoice(card.getId(), TODAY, null);
        payments.payInvoice(card.getId(), TODAY, null);
        flushAndClear();

        assertThat(cashEvents()).hasSize(1);
    }

    @Test
    void payingTheInvoiceConfirmsItsScheduledPurchasesOnly() {
        Card card = card();
        Transaction inside = purchase(card, LocalDate.of(2026, 6, 5), "-100.00", "scheduled");
        Transaction nextCycle = purchase(card, LocalDate.of(2026, 6, 10), "-50.00", "scheduled");

        payments.payInvoice(card.getId(), TODAY, null);
        flushAndClear();

        assertThat(transactions.findById(inside.getId()).orElseThrow().getStatus())
                .isEqualTo("done");
        assertThat(transactions.findById(nextCycle.getId()).orElseThrow().getStatus())
                .isEqualTo("scheduled");
    }

    private List<Transaction> cashEvents() {
        return transactions.findAll().stream().filter(t -> t.getCard() == null).toList();
    }

    private Card card() {
        Card card = new Card();
        card.setName("Cartão Teste");
        card.setColor("#8a05be");
        card.setLast4("0000");
        card.setCloseDay(8);
        card.setInvoiceDue(16);
        CardInstallment installment = new CardInstallment();
        installment.setCard(card);
        installment.setLabel("Notebook");
        installment.setMonthly(new BigDecimal("30.00"));
        installment.setFirstCloseDate(CLOSE);
        installment.setInstallmentCount(2);
        installment.setRemaining(2);
        card.getInstallments().add(installment);
        return cards.saveAndFlush(card);
    }

    private void purchase(Card card, LocalDate date, String amount) {
        purchase(card, date, amount, "done");
    }

    private Transaction purchase(Card card, LocalDate date, String amount, String status) {
        Transaction tx = new Transaction();
        tx.setCard(card);
        tx.setDate(date);
        tx.setAmount(new BigDecimal(amount));
        tx.setCategory("mercado");
        tx.setLabel("Compra");
        tx.setStatus(status);
        return transactions.saveAndFlush(tx);
    }
}
