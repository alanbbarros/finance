package com.finance.api.debt;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.finance.api.card.Card;
import com.finance.api.card.CardBillingService;
import com.finance.api.card.CardRepository;
import com.finance.api.debt.dto.DebtAdvanceRequest;
import com.finance.api.debt.dto.DebtDto;
import com.finance.api.debt.dto.DebtRequest;
import com.finance.api.support.TestClocks;
import com.finance.api.transaction.Transaction;
import com.finance.api.transaction.TransactionRepository;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class DebtControllerTest {

    private final DebtRepository debtRepository = mock(DebtRepository.class);
    private final DebtInstallmentRepository installmentRepository = mock(DebtInstallmentRepository.class);
    private final CardRepository cardRepository = mock(CardRepository.class);
    private final TransactionRepository transactionRepository = mock(TransactionRepository.class);
    private final DebtController controller = new DebtController(
            debtRepository,
            installmentRepository,
            cardRepository,
            transactionRepository,
            new CardBillingService(transactionRepository),
            TestClocks.saoPaulo("2026-06-15T12:00"));

    private Debt debt(UUID id, int pendingInstallments) {
        Debt debt = new Debt();
        debt.setId(id);
        debt.setLabel("Emprestimo");
        debt.setCreditor("Banco");
        debt.setCategory("emprestimo");
        debt.setOriginalAmount(new BigDecimal("1800.00"));
        debt.setTotalAmount(new BigDecimal("2100.00"));
        debt.setTotalInstallments(pendingInstallments);
        debt.setMonthlyAmount(new BigDecimal("700.00"));
        for (int i = 1; i <= pendingInstallments; i++) {
            DebtInstallment installment = new DebtInstallment();
            installment.setId(UUID.randomUUID());
            installment.setDebt(debt);
            installment.setSequenceNo(i);
            installment.setDueDate(LocalDate.of(2026, 5 + i, 20));
            installment.setPlannedAmount(new BigDecimal("700.00"));
            debt.getInstallments().add(installment);
        }
        return debt;
    }

    private void stubFindAndSave(Debt debt) {
        when(debtRepository.findForUpdateById(debt.getId())).thenReturn(Optional.of(debt));
        when(debtRepository.save(any(Debt.class))).thenAnswer(inv -> inv.getArgument(0));
        when(transactionRepository.save(any(Transaction.class))).thenAnswer(inv -> inv.getArgument(0));
    }

    @Test
    void payNextCreatesCashEventAndRefreshesAggregates() {
        Debt debt = debt(UUID.randomUUID(), 2);
        stubFindAndSave(debt);

        DebtDto dto = controller.payNext(debt.getId());

        ArgumentCaptor<Transaction> captor = ArgumentCaptor.forClass(Transaction.class);
        verify(transactionRepository).save(captor.capture());
        Transaction tx = captor.getValue();
        assertThat(tx.getAmount()).isEqualByComparingTo("-700.00");
        assertThat(tx.getCategory()).isEqualTo("emprestimo");
        assertThat(tx.getStatus()).isEqualTo("done");
        assertThat(tx.getLabel()).isEqualTo("Parcela 1/2 - Emprestimo");

        DebtInstallment paid = debt.getInstallments().get(0);
        assertThat(paid.getStatus()).isEqualTo("paid");
        assertThat(paid.getPaidAmount()).isEqualByComparingTo("700.00");
        assertThat(paid.getTransaction()).isSameAs(tx);

        assertThat(dto.paidInstallments()).isEqualTo(1);
        assertThat(dto.nextDueDate()).isEqualTo(LocalDate.of(2026, 7, 20));
    }

    @Test
    void payNextOnPayrollDebtDoesNotCreateCashEvent() {
        Debt debt = debt(UUID.randomUUID(), 2);
        debt.setPayrollDeducted(true);
        stubFindAndSave(debt);

        controller.payNext(debt.getId());

        verify(transactionRepository, never()).save(any(Transaction.class));
        assertThat(debt.getInstallments().get(0).getStatus()).isEqualTo("paid");
        assertThat(debt.getInstallments().get(0).getTransaction()).isNull();
    }

    @Test
    void payNextOnSettlementDebtIsRejected() {
        Debt debt = debt(UUID.randomUUID(), 2);
        debt.setSettlement(true);
        stubFindAndSave(debt);

        assertThatThrownBy(() -> controller.payNext(debt.getId())).isInstanceOf(IllegalArgumentException.class);
        verify(transactionRepository, never()).save(any(Transaction.class));
        assertThat(debt.getInstallments().get(0).getStatus()).isEqualTo("pending");
    }

    @Test
    void advanceCreatesSingleCashEventAndMarksInstallmentsAdvanced() {
        Debt debt = debt(UUID.randomUUID(), 3);
        stubFindAndSave(debt);
        DebtInstallment second = debt.getInstallments().get(1);
        DebtInstallment third = debt.getInstallments().get(2);
        when(installmentRepository.findById(second.getId())).thenReturn(Optional.of(second));
        when(installmentRepository.findById(third.getId())).thenReturn(Optional.of(third));

        LocalDate date = LocalDate.of(2026, 6, 12);
        // Duas parcelas de 700 quitadas por 1300 (desconto de antecipacao).
        DebtDto dto = controller.advance(
                debt.getId(),
                new DebtAdvanceRequest(List.of(second.getId(), third.getId()), new BigDecimal("1300.00"), date));

        ArgumentCaptor<Transaction> captor = ArgumentCaptor.forClass(Transaction.class);
        verify(transactionRepository).save(captor.capture());
        Transaction tx = captor.getValue();
        assertThat(tx.getAmount()).isEqualByComparingTo("-1300.00");
        assertThat(tx.getDate()).isEqualTo(date);
        assertThat(tx.getStatus()).isEqualTo("done");

        assertThat(second.getStatus()).isEqualTo("advanced");
        assertThat(third.getStatus()).isEqualTo("advanced");
        // O valor pago fica registrado uma unica vez para nao duplicar somas.
        assertThat(second.getPaidAmount()).isEqualByComparingTo("1300.00");
        assertThat(third.getPaidAmount()).isEqualByComparingTo("0.00");
        assertThat(second.getTransaction()).isSameAs(tx);
        assertThat(third.getTransaction()).isSameAs(tx);

        assertThat(dto.paidInstallments()).isEqualTo(2);
        assertThat(dto.nextDueDate()).isEqualTo(debt.getInstallments().get(0).getDueDate());
        assertThat(dto.paidAmount()).isEqualByComparingTo("1300.00");
        assertThat(dto.remainingAmount()).isEqualByComparingTo("700.00");
        assertThat(dto.projectedTotalAmount()).isEqualByComparingTo("2000.00");
        assertThat(dto.savedAmount()).isEqualByComparingTo("100.00");
    }

    /** Fecha dia 8 e vence dia 16: em 15/06 a fatura aberta é a que fecha em 08/07. */
    private Card card(Debt debt) {
        Card card = new Card();
        card.setId(UUID.randomUUID());
        card.setCloseDay(8);
        card.setInvoiceDue(16);
        debt.setCard(card);
        when(cardRepository.findForUpdate(card.getId())).thenReturn(Optional.of(card));
        return card;
    }

    @Test
    void payNextOnCardDebtGoesToTheOpenInvoice() {
        Debt debt = debt(UUID.randomUUID(), 2);
        Card card = card(debt);
        card.getPaidInvoices().put(LocalDate.of(2026, 6, 8), new BigDecimal("300.00"));
        stubFindAndSave(debt);

        controller.payNext(debt.getId());

        ArgumentCaptor<Transaction> captor = ArgumentCaptor.forClass(Transaction.class);
        verify(transactionRepository).save(captor.capture());
        assertThat(captor.getValue().getCard()).isSameAs(card);
    }

    @Test
    void advanceOnCardDebtRejectsDateInsidePaidInvoice() {
        Debt debt = debt(UUID.randomUUID(), 2);
        card(debt).getPaidInvoices().put(LocalDate.of(2026, 6, 8), new BigDecimal("300.00"));
        stubFindAndSave(debt);
        DebtInstallment last = debt.getInstallments().get(1);
        when(installmentRepository.findById(last.getId())).thenReturn(Optional.of(last));

        assertThatThrownBy(() -> controller.advance(
                        debt.getId(),
                        new DebtAdvanceRequest(
                                List.of(last.getId()), new BigDecimal("650.00"), LocalDate.of(2026, 6, 5))))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("fatura já paga");

        verify(transactionRepository, never()).save(any(Transaction.class));
        assertThat(last.getStatus()).isEqualTo("pending");
    }

    @Test
    void advanceRejectsFutureDate() {
        Debt debt = debt(UUID.randomUUID(), 2);
        stubFindAndSave(debt);
        DebtInstallment last = debt.getInstallments().get(1);

        assertThatThrownBy(() -> controller.advance(
                        debt.getId(),
                        new DebtAdvanceRequest(
                                List.of(last.getId()), new BigDecimal("650.00"), LocalDate.of(2026, 6, 16))))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("futura");
    }

    @Test
    void advanceRejectsNonPositiveAmountAndNonPendingInstallments() {
        Debt debt = debt(UUID.randomUUID(), 2);
        stubFindAndSave(debt);
        DebtInstallment first = debt.getInstallments().get(0);
        when(installmentRepository.findById(first.getId())).thenReturn(Optional.of(first));

        assertThatThrownBy(() -> controller.advance(
                        debt.getId(),
                        new DebtAdvanceRequest(
                                List.of(first.getId()), new BigDecimal("-10.00"), LocalDate.of(2026, 6, 12))))
                .isInstanceOf(IllegalArgumentException.class);

        first.setStatus("paid");
        assertThatThrownBy(() -> controller.advance(
                        debt.getId(),
                        new DebtAdvanceRequest(
                                List.of(first.getId()), new BigDecimal("700.00"), LocalDate.of(2026, 6, 12))))
                .isInstanceOf(IllegalArgumentException.class);

        verify(transactionRepository, never()).save(any(Transaction.class));
    }

    @Test
    void advanceRejectsInstallmentsThatAreNotTheLastPendingOnes() {
        Debt debt = debt(UUID.randomUUID(), 3);
        stubFindAndSave(debt);
        DebtInstallment first = debt.getInstallments().get(0);
        when(installmentRepository.findById(first.getId())).thenReturn(Optional.of(first));

        assertThatThrownBy(() -> controller.advance(
                        debt.getId(),
                        new DebtAdvanceRequest(
                                List.of(first.getId()), new BigDecimal("650.00"), LocalDate.of(2026, 6, 12))))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("last pending");

        verify(transactionRepository, never()).save(any(Transaction.class));
    }

    @Test
    void createBuildsScheduleRespectingAlreadyPaidInstallments() {
        when(debtRepository.save(any(Debt.class))).thenAnswer(inv -> inv.getArgument(0));

        // Divida ja em andamento: 2 de 4 parcelas pagas, proxima vence 10/07.
        DebtDto dto = controller.create(new DebtRequest(
                "Emprestimo",
                "Banco",
                new BigDecimal("2400.00"),
                new BigDecimal("2800.00"),
                4,
                2,
                new BigDecimal("700.00"),
                LocalDate.of(2026, 7, 10),
                "emprestimo",
                false,
                false,
                false,
                null));

        assertThat(dto.installments()).hasSize(4);
        assertThat(dto.installments().get(0).status()).isEqualTo("paid");
        assertThat(dto.installments().get(1).status()).isEqualTo("paid");
        assertThat(dto.installments().get(2).status()).isEqualTo("pending");
        assertThat(dto.installments().get(3).status()).isEqualTo("pending");
        // Datas reconstruidas para tras e para frente a partir do proximo vencimento.
        assertThat(dto.installments().get(0).dueDate()).isEqualTo(LocalDate.of(2026, 5, 10));
        assertThat(dto.installments().get(1).dueDate()).isEqualTo(LocalDate.of(2026, 6, 10));
        assertThat(dto.installments().get(2).dueDate()).isEqualTo(LocalDate.of(2026, 7, 10));
        assertThat(dto.installments().get(3).dueDate()).isEqualTo(LocalDate.of(2026, 8, 10));
        assertThat(dto.paidInstallments()).isEqualTo(2);
        assertThat(dto.nextDueDate()).isEqualTo(LocalDate.of(2026, 7, 10));
        assertThat(dto.originalAmount()).isEqualByComparingTo("2400.00");
        assertThat(dto.projectedTotalAmount()).isEqualByComparingTo("2800.00");
    }

    @Test
    void createRejectsDebtThatIsBothPayrollAndSettlement() {
        assertThatThrownBy(() -> controller.create(new DebtRequest(
                        "Emprestimo",
                        "Banco",
                        new BigDecimal("2400.00"),
                        new BigDecimal("2800.00"),
                        4,
                        0,
                        new BigDecimal("700.00"),
                        LocalDate.of(2026, 7, 10),
                        "emprestimo",
                        false,
                        true,
                        true,
                        null)))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void legacyRequestsCanOmitOriginalAmountWithoutOverwritingItOnUpdate() {
        when(debtRepository.save(any(Debt.class))).thenAnswer(inv -> inv.getArgument(0));
        LocalDate dueDate = LocalDate.of(2026, 6, 20);
        DebtRequest legacyRequest = new DebtRequest(
                "Emprestimo",
                "Banco",
                null,
                new BigDecimal("1400.00"),
                2,
                0,
                new BigDecimal("700.00"),
                dueDate,
                "emprestimo",
                false,
                false,
                false,
                null);

        assertThat(controller.create(legacyRequest).originalAmount()).isEqualByComparingTo("1400.00");

        Debt existing = debt(UUID.randomUUID(), 2);
        existing.setNextDueDate(dueDate);
        stubFindAndSave(existing);
        assertThat(controller.update(existing.getId(), legacyRequest).originalAmount())
                .isEqualByComparingTo("1800.00");
    }
}
