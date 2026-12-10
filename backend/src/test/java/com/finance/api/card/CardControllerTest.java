package com.finance.api.card;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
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
import java.time.LocalDate;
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

        controller.addPurchase(card.getId(), new AddPurchaseRequest("Notebook", new BigDecimal("1000.00"), 3, null));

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

        controller.addPurchase(card.getId(), new AddPurchaseRequest("Fone", new BigDecimal("25.00"), 8, null));

        // 25 / 8 = 3.125 -> 3.13 (meio centavo arredonda para cima).
        assertThat(card.getInstallments().get(0).getMonthly()).isEqualByComparingTo("3.13");
    }

    @Test
    void newPurchaseDoesNotChangeTheAlreadyClosedInvoice() {
        Card card = card(UUID.randomUUID());
        card.setCloseDay(1); // hoje (relógio fixo) é dia 15: a fatura do dia 1 já fechou
        stub(card);

        CardDto dto = controller.addPurchase(
                card.getId(), new AddPurchaseRequest("Notebook", new BigDecimal("900.00"), 3, null));

        assertThat(dto.bill()).isEqualByComparingTo("0.00");
        assertThat(dto.nextBill()).isEqualByComparingTo("300.00");
    }

    // Relógio fixo em 15/06/2026; o cartão fecha no dia 8. Sem data, a compra de
    // hoje cai na fatura de 08/07: as datas abaixo provam que a enviada vale.

    @Test
    void purchaseOnTheCloseDayGoesIntoThatInvoice() {
        Card card = card(UUID.randomUUID());
        stub(card);

        controller.addPurchase(card.getId(), purchase("Mercado", "120.00", 1, LocalDate.of(2026, 5, 8)));

        assertThat(card.getInstallments().get(0).getFirstCloseDate()).isEqualTo(LocalDate.of(2026, 5, 8));
    }

    @Test
    void purchaseAfterTheCloseDayGoesIntoTheNextInvoice() {
        Card card = card(UUID.randomUUID());
        stub(card);

        controller.addPurchase(card.getId(), purchase("Mercado", "120.00", 1, LocalDate.of(2026, 5, 9)));

        assertThat(card.getInstallments().get(0).getFirstCloseDate()).isEqualTo(LocalDate.of(2026, 6, 8));
    }

    @Test
    void datedInstallmentPurchaseSpreadsFromTheInvoiceOfItsDate() {
        Card card = card(UUID.randomUUID());
        stub(card);

        CardDto dto =
                controller.addPurchase(card.getId(), purchase("Notebook", "900.00", 3, LocalDate.of(2026, 5, 20)));

        CardInstallment installment = card.getInstallments().get(0);
        assertThat(installment.getFirstCloseDate()).isEqualTo(LocalDate.of(2026, 6, 8));
        assertThat(installment.getInstallmentCount()).isEqualTo(3);
        assertThat(installment.getRemaining()).isEqualTo(3);
        // Parcelas em 08/06 (já fechada, a pagar), 08/07 (aberta) e 08/08; 08/09 fica de fora.
        assertThat(dto.bill()).isEqualByComparingTo("300.00");
        assertThat(dto.nextBill()).isEqualByComparingTo("300.00");
        assertThat(billedInCycleClosing(card, LocalDate.of(2026, 8, 8))).isEqualByComparingTo("300.00");
        assertThat(billedInCycleClosing(card, LocalDate.of(2026, 9, 8))).isEqualByComparingTo("0.00");
        assertThat(billedInCycleClosing(card, LocalDate.of(2026, 5, 8))).isEqualByComparingTo("0.00");
    }

    @Test
    void purchaseWithoutDateStartsInTodaysInvoice() {
        Card card = card(UUID.randomUUID());
        stub(card);

        controller.addPurchase(card.getId(), purchase("Fone", "60.00", 2, null));

        assertThat(card.getInstallments().get(0).getFirstCloseDate()).isEqualTo(LocalDate.of(2026, 7, 8));
    }

    @Test
    void purchaseWithoutDateSkipsTodaysInvoiceWhenItIsAlreadyPaid() {
        Card card = card(UUID.randomUUID());
        card.setCloseDay(15); // fecha hoje e já foi paga
        card.getPaidInvoices().put(LocalDate.of(2026, 6, 15), new BigDecimal("0.00"));
        stub(card);

        controller.addPurchase(card.getId(), purchase("Fone", "60.00", 2, null));

        assertThat(card.getInstallments().get(0).getFirstCloseDate()).isEqualTo(LocalDate.of(2026, 7, 15));
    }

    @Test
    void datedPurchaseIsRefusedWhenItsInvoiceIsAlreadyPaid() {
        Card card = card(UUID.randomUUID());
        card.getPaidInvoices().put(LocalDate.of(2026, 6, 8), new BigDecimal("0.00"));
        stub(card);

        assertThatThrownBy(() -> controller.addPurchase(
                        card.getId(), purchase("Mercado", "120.00", 1, LocalDate.of(2026, 6, 1))))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("fatura já fechada");
        assertThat(card.getInstallments()).isEmpty();
    }

    @Test
    void datedPurchaseIsRefusedWhenALaterInstallmentFallsIntoAPaidInvoice() {
        Card card = card(UUID.randomUUID());
        card.getPaidInvoices().put(LocalDate.of(2026, 6, 8), new BigDecimal("0.00"));
        stub(card);

        // 1ª parcela em 08/05 (a pagar), 2ª em 08/06 (já paga).
        assertThatThrownBy(() -> controller.addPurchase(
                        card.getId(), purchase("Notebook", "900.00", 3, LocalDate.of(2026, 5, 1))))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(card.getInstallments()).isEmpty();
    }

    @Test
    void datedPurchaseIsRefusedInAnUnverifiedHistoricalInvoice() {
        Card card = card(UUID.randomUUID());
        card.setLastPaidCloseDate(LocalDate.of(2026, 6, 8));
        stub(card);

        assertThatThrownBy(() -> controller.addPurchase(
                        card.getId(), purchase("Mercado", "120.00", 1, LocalDate.of(2026, 4, 20))))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(card.getInstallments()).isEmpty();
    }

    private static AddPurchaseRequest purchase(String label, String total, int installments, LocalDate date) {
        return new AddPurchaseRequest(label, new BigDecimal(total), installments, date);
    }

    private BigDecimal billedInCycleClosing(Card card, LocalDate closeDate) {
        return billingService.computeBill(card, billingService.currentCycle(card, closeDate));
    }
}
