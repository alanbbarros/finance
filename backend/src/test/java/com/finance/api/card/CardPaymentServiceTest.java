package com.finance.api.card;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import com.finance.api.transaction.Transaction;
import com.finance.api.transaction.TransactionRepository;

class CardPaymentServiceTest {

    private final CardRepository cardRepository = mock(CardRepository.class);
    private final TransactionRepository transactionRepository = mock(TransactionRepository.class);
    private final CardBillingService billingService = new CardBillingService(transactionRepository);
    private final CardPaymentService service =
            new CardPaymentService(cardRepository, billingService, transactionRepository);

    private Card card(UUID id) {
        Card card = new Card();
        card.setId(id);
        card.setName("Nubank");
        card.setCloseDay(8);
        card.setInvoiceDue(16);
        return card;
    }

    private Transaction purchase(String amount) {
        Transaction tx = new Transaction();
        tx.setAmount(new BigDecimal(amount));
        return tx;
    }

    @Test
    void payingUnpaidInvoiceCreatesCashEventWithoutCardLink() {
        UUID id = UUID.randomUUID();
        Card card = card(id);
        CardInstallment installment = new CardInstallment();
        installment.setRemaining(3);
        installment.setFirstCloseDate(LocalDate.of(2026, 6, 8));
        installment.setInstallmentCount(3);
        installment.setMonthly(new BigDecimal("100.00"));
        card.getInstallments().add(installment);

        when(cardRepository.findForUpdate(id)).thenReturn(Optional.of(card));
        when(cardRepository.save(any(Card.class))).thenAnswer(inv -> inv.getArgument(0));
        when(transactionRepository.findByCardAndDateBetweenOrderByDateAscIdAsc(any(), any(), any()))
                .thenReturn(java.util.List.of(purchase("-250.00"), purchase("-50.00")));
        when(transactionRepository.save(any(Transaction.class))).thenAnswer(inv -> inv.getArgument(0));

        LocalDate today = LocalDate.of(2026, 6, 11); // fatura fechada em 08/06
        service.payLastClosedInvoice(id, today);

        ArgumentCaptor<Transaction> captor = ArgumentCaptor.forClass(Transaction.class);
        verify(transactionRepository).save(captor.capture());
        Transaction payment = captor.getValue();
        assertThat(payment.getAmount()).isEqualByComparingTo("-400.00");
        assertThat(payment.getType()).isEqualTo(Transaction.TYPE_INVOICE_PAYMENT);
        assertThat(payment.getCard()).isNull();
        assertThat(payment.getStatus()).isEqualTo("done");
        assertThat(payment.getDate()).isEqualTo(today);

        assertThat(card.getPaidInvoices().get(LocalDate.of(2026, 6, 8))).isEqualByComparingTo("400.00");
        assertThat(installment.getRemaining()).isEqualTo(2);
    }

    @Test
    void payingAlreadyPaidInvoiceIsIdempotent() {
        UUID id = UUID.randomUUID();
        Card card = card(id);
        card.setLastPaidCloseDate(LocalDate.of(2026, 6, 8));
        when(cardRepository.findForUpdate(id)).thenReturn(Optional.of(card));

        service.payLastClosedInvoice(id, LocalDate.of(2026, 6, 11));

        verify(transactionRepository, never()).save(any(Transaction.class));
        verify(cardRepository, never()).save(any(Card.class));
    }

    @Test
    void zeroBillMarksPaidWithoutCreatingTransaction() {
        UUID id = UUID.randomUUID();
        Card card = card(id);
        when(cardRepository.findForUpdate(id)).thenReturn(Optional.of(card));
        when(cardRepository.save(any(Card.class))).thenAnswer(inv -> inv.getArgument(0));
        when(transactionRepository.findByCardAndDateBetweenOrderByDateAscIdAsc(any(), any(), any()))
                .thenReturn(java.util.List.of());

        service.payLastClosedInvoice(id, LocalDate.of(2026, 6, 11));

        verify(transactionRepository, never()).save(any(Transaction.class));
        assertThat(card.getPaidInvoices().get(LocalDate.of(2026, 6, 8))).isEqualByComparingTo("0");
    }
}
