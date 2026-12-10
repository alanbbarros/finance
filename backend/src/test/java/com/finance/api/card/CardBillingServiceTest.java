package com.finance.api.card;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.finance.api.transaction.Transaction;
import com.finance.api.transaction.TransactionRepository;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;

class CardBillingServiceTest {

    private final TransactionRepository transactionRepository = mock(TransactionRepository.class);
    private final CardBillingService service = new CardBillingService(transactionRepository);

    @Test
    void currentCycleClampsCloseDayToEndOfShortMonth() {
        Card card = card(31, 10);

        BillingCycle cycle = service.currentCycle(card, LocalDate.of(2026, 2, 15));

        assertThat(cycle.startDate()).isEqualTo(LocalDate.of(2026, 2, 1));
        assertThat(cycle.closeDate()).isEqualTo(LocalDate.of(2026, 2, 28));
        assertThat(cycle.dueDate()).isEqualTo(LocalDate.of(2026, 3, 10));
    }

    @Test
    void currentCycleMovesToNextMonthAfterCloseDay() {
        Card card = card(20, 5);

        BillingCycle cycle = service.currentCycle(card, LocalDate.of(2026, 6, 21));

        assertThat(cycle.startDate()).isEqualTo(LocalDate.of(2026, 6, 21));
        assertThat(cycle.closeDate()).isEqualTo(LocalDate.of(2026, 7, 20));
        assertThat(cycle.dueDate()).isEqualTo(LocalDate.of(2026, 8, 5));
    }

    @Test
    void dueDateStaysInCloseMonthWhenDueDayIsAfterCloseDay() {
        Card card = card(10, 25);

        BillingCycle cycle = service.currentCycle(card, LocalDate.of(2026, 6, 5));

        assertThat(cycle.startDate()).isEqualTo(LocalDate.of(2026, 5, 11));
        assertThat(cycle.closeDate()).isEqualTo(LocalDate.of(2026, 6, 10));
        assertThat(cycle.dueDate()).isEqualTo(LocalDate.of(2026, 6, 25));
    }

    @Test
    void installmentCyclesFollowTheCloseDayThroughShortMonths() {
        Card card = card(31, 10);
        BillingCycle first = service.currentCycle(card, LocalDate.of(2026, 1, 20));

        List<BillingCycle> cycles = service.installmentCycles(card, first, 3);

        assertThat(cycles)
                .extracting(BillingCycle::closeDate)
                .containsExactly(LocalDate.of(2026, 1, 31), LocalDate.of(2026, 2, 28), LocalDate.of(2026, 3, 31));
    }

    @Test
    void computeBillSumsOnlyCardChargesAndOpenInstallments() {
        Card card = card(20, 5);
        card.getInstallments().add(installment("100.00", 2));
        card.getInstallments().add(installment("45.00", 0));
        BillingCycle cycle = service.currentCycle(card, LocalDate.of(2026, 6, 10));
        when(transactionRepository.findByCardAndDateBetweenOrderByDateAscIdAsc(
                        card, cycle.startDate(), cycle.closeDate()))
                .thenReturn(List.of(transaction("-80.25"), transaction("25.00"), transaction("-19.75")));

        BigDecimal bill = service.computeBill(card, cycle);

        assertThat(bill).isEqualByComparingTo("200.00");
    }

    @Test
    void theLegacyMarkerOnlyConfirmsTheMatchingCycle() {
        Card card = card(20, 5);
        BillingCycle cycle = service.currentCycle(card, LocalDate.of(2026, 6, 10));

        assertThat(service.isPaid(card, cycle)).isFalse();

        card.setLastPaidCloseDate(LocalDate.of(2026, 6, 19));
        assertThat(service.isPaid(card, cycle)).isFalse();

        card.setLastPaidCloseDate(LocalDate.of(2026, 6, 20));
        assertThat(service.isPaid(card, cycle)).isTrue();
        assertThat(service.isPaid(card, service.currentCycle(card, LocalDate.of(2026, 5, 20))))
                .isFalse();
    }

    private static Card card(int closeDay, int invoiceDue) {
        Card card = new Card();
        card.setCloseDay(closeDay);
        card.setInvoiceDue(invoiceDue);
        return card;
    }

    private static CardInstallment installment(String monthly, int remaining) {
        CardInstallment installment = new CardInstallment();
        installment.setMonthly(new BigDecimal(monthly));
        installment.setRemaining(remaining);
        installment.setFirstCloseDate(LocalDate.of(2026, 6, 20));
        installment.setInstallmentCount(remaining);
        return installment;
    }

    private static Transaction transaction(String amount) {
        Transaction transaction = new Transaction();
        transaction.setAmount(new BigDecimal(amount));
        return transaction;
    }
}
