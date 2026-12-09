package com.finance.api.card;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.finance.api.card.dto.AddPurchaseRequest;
import com.finance.api.card.dto.CardDto;
import com.finance.api.debt.DebtRepository;
import com.finance.api.recurring.RecurringTransactionRepository;
import com.finance.api.support.TestClocks;
import com.finance.api.transaction.TransactionRepository;
import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class CardControllerTest {

    private final CardRepository cardRepository = mock(CardRepository.class);
    private final TransactionRepository transactionRepository = mock(TransactionRepository.class);
    private final CardBillingService billingService = new CardBillingService(transactionRepository);
    private final CardPaymentService paymentService =
            new CardPaymentService(cardRepository, billingService, transactionRepository);
    private final CardController controller = new CardController(
            cardRepository,
            billingService,
            paymentService,
            mock(DebtRepository.class),
            mock(RecurringTransactionRepository.class),
            TestClocks.saoPaulo("2026-06-15T12:00"));

    private Card card(UUID id) {
        Card card = new Card();
        card.setId(id);
        card.setName("Nubank");
        card.setCloseDay(8);
        card.setInvoiceDue(16);
        return card;
    }

    private void stub(Card card) {
        when(cardRepository.findForUpdate(card.getId())).thenReturn(Optional.of(card));
        when(cardRepository.save(any(Card.class))).thenAnswer(inv -> inv.getArgument(0));
        when(transactionRepository.findByCardAndDateBetweenOrderByDateAscIdAsc(any(), any(), any()))
                .thenReturn(List.of());
    }

    @Test
    void addPurchaseDividesTotalWithHalfUpRoundingToCents() {
        Card card = card(UUID.randomUUID());
        stub(card);

        controller.addPurchase(card.getId(), new AddPurchaseRequest("Notebook", new BigDecimal("1000.00"), 3));

        CardInstallment installment = card.getInstallments().get(0);
        // 1000 / 3 = 333.333... -> 333.33 (HALF_UP, 2 casas). 3 x 333.33 = 999.99:
        // o residuo de R$ 0,01 e aceito; a fatura usa o valor mensal arredondado.
        assertThat(installment.getMonthly()).isEqualByComparingTo("333.33");
        assertThat(installment.getRemaining()).isEqualTo(3);
        assertThat(installment.getLabel()).isEqualTo("Notebook");
    }

    @Test
    void addPurchaseRoundsHalfCentUp() {
        Card card = card(UUID.randomUUID());
        stub(card);

        controller.addPurchase(card.getId(), new AddPurchaseRequest("Fone", new BigDecimal("25.00"), 8));

        // 25 / 8 = 3.125 -> 3.13 (meio centavo arredonda para cima).
        assertThat(card.getInstallments().get(0).getMonthly()).isEqualByComparingTo("3.13");
    }

    @Test
    void newPurchaseDoesNotChangeTheAlreadyClosedInvoice() {
        Card card = card(UUID.randomUUID());
        card.setCloseDay(1); // hoje (relógio fixo) é dia 15: a fatura do dia 1 já fechou
        stub(card);

        CardDto dto =
                controller.addPurchase(card.getId(), new AddPurchaseRequest("Notebook", new BigDecimal("900.00"), 3));

        assertThat(dto.bill()).isEqualByComparingTo("0.00");
        assertThat(dto.nextBill()).isEqualByComparingTo("300.00");
    }
}
