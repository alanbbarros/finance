package com.finance.api.settlement;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.finance.api.debt.Debt;
import com.finance.api.debt.DebtInstallment;
import com.finance.api.debt.DebtRepository;
import com.finance.api.transaction.Transaction;
import com.finance.api.transaction.TransactionRepository;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class SettlementServiceTest {

    private final SettlementRepository settlementRepository = mock(SettlementRepository.class);
    private final SettlementItemRepository itemRepository = mock(SettlementItemRepository.class);
    private final DebtRepository debtRepository = mock(DebtRepository.class);
    private final TransactionRepository transactionRepository = mock(TransactionRepository.class);
    private final SettlementService service =
            new SettlementService(settlementRepository, itemRepository, debtRepository, transactionRepository);

    private Debt fatherDebt() {
        Debt debt = new Debt();
        debt.setLabel("Carro");
        debt.setSettlement(true);
        debt.setTotalInstallments(60);
        debt.setMonthlyAmount(new BigDecimal("700.00"));
        DebtInstallment due = new DebtInstallment();
        due.setId(UUID.randomUUID());
        due.setDebt(debt);
        due.setSequenceNo(13);
        due.setDueDate(LocalDate.of(2026, 6, 20));
        due.setPlannedAmount(new BigDecimal("700.00"));
        DebtInstallment future = new DebtInstallment();
        future.setId(UUID.randomUUID());
        future.setDebt(debt);
        future.setSequenceNo(14);
        future.setDueDate(LocalDate.of(2026, 7, 20));
        future.setPlannedAmount(new BigDecimal("700.00"));
        debt.getInstallments().add(due);
        debt.getInstallments().add(future);
        return debt;
    }

    private Transaction fatherPurchase(String amount, LocalDate date) {
        Transaction tx = new Transaction();
        tx.setId(UUID.randomUUID());
        tx.setLabel("Compra do pai");
        tx.setAmount(new BigDecimal(amount));
        tx.setDate(date);
        tx.setStatus("done");
        tx.setThirdParty(true);
        return tx;
    }

    @Test
    void previewCollectsDueInstallmentsAndUnsettledCredits() {
        Debt debt = fatherDebt();
        Transaction credit = fatherPurchase("-120.00", LocalDate.of(2026, 6, 5));
        when(debtRepository.findBySettlementTrue()).thenReturn(List.of(debt));
        when(itemRepository.findSettledTransactionIds()).thenReturn(Set.of());
        when(transactionRepository.findByThirdPartyTrueAndDateLessThanEqualOrderByDateAscIdAsc(
                        LocalDate.of(2026, 6, 30)))
                .thenReturn(List.of(credit));

        List<DebtInstallment> debits = service.pendingDebitInstallments("2026-06");
        List<Transaction> credits = service.unsettledCredits("2026-06");

        assertThat(debits).hasSize(1);
        assertThat(debits.get(0).getSequenceNo()).isEqualTo(13);
        assertThat(credits).containsExactly(credit);
    }

    @Test
    void previewIgnoresAlreadySettledCredits() {
        Transaction credit = fatherPurchase("-120.00", LocalDate.of(2026, 6, 5));
        when(itemRepository.findSettledTransactionIds()).thenReturn(Set.of(credit.getId()));
        when(transactionRepository.findByThirdPartyTrueAndDateLessThanEqualOrderByDateAscIdAsc(any()))
                .thenReturn(List.of(credit));

        assertThat(service.unsettledCredits("2026-06")).isEmpty();
    }

    @Test
    void confirmCreatesSinglePixMarksInstallmentsAndLinksItems() {
        Debt debt = fatherDebt();
        Transaction credit = fatherPurchase("-120.00", LocalDate.of(2026, 6, 5));
        when(settlementRepository.existsByMonthKey("2026-06")).thenReturn(false);
        when(debtRepository.findBySettlementTrue()).thenReturn(List.of(debt));
        when(itemRepository.findSettledTransactionIds()).thenReturn(Set.of());
        when(transactionRepository.findByThirdPartyTrueAndDateLessThanEqualOrderByDateAscIdAsc(any()))
                .thenReturn(List.of(credit));
        when(transactionRepository.save(any(Transaction.class))).thenAnswer(inv -> inv.getArgument(0));
        when(debtRepository.save(any(Debt.class))).thenAnswer(inv -> inv.getArgument(0));
        when(settlementRepository.save(any(Settlement.class))).thenAnswer(inv -> inv.getArgument(0));

        LocalDate payday = LocalDate.of(2026, 6, 30);
        Settlement settlement = service.confirm("2026-06", payday, new BigDecimal("-30.00"), "Cerveja do churrasco");

        // Pix unico: 700 - 120 - 30 = 550
        ArgumentCaptor<Transaction> txCaptor = ArgumentCaptor.forClass(Transaction.class);
        verify(transactionRepository).save(txCaptor.capture());
        Transaction pix = txCaptor.getValue();
        assertThat(pix.getAmount()).isEqualByComparingTo("-550.00");
        assertThat(pix.getType()).isEqualTo(Transaction.TYPE_SETTLEMENT);
        assertThat(pix.getDate()).isEqualTo(payday);

        assertThat(settlement.getTotalAmount()).isEqualByComparingTo("550.00");
        assertThat(settlement.getItems()).hasSize(3);
        assertThat(settlement.getItems())
                .extracting(SettlementItem::getKind)
                .containsExactly(
                        SettlementItem.KIND_DEBT_INSTALLMENT,
                        SettlementItem.KIND_THIRD_PARTY_TX,
                        SettlementItem.KIND_ADJUSTMENT);

        DebtInstallment paid = debt.getInstallments().get(0);
        assertThat(paid.getStatus()).isEqualTo("paid");
        assertThat(paid.getPaidAt()).isEqualTo(payday);
        assertThat(paid.getTransaction()).isSameAs(pix);
        assertThat(debt.getInstallments().get(1).getStatus()).isEqualTo("pending");
        assertThat(debt.getPaidInstallments()).isEqualTo(1);
        assertThat(debt.getNextDueDate()).isEqualTo(LocalDate.of(2026, 7, 20));
    }

    @Test
    void confirmRejectsDuplicateMonth() {
        when(settlementRepository.existsByMonthKey("2026-06")).thenReturn(true);

        assertThatThrownBy(() -> service.confirm("2026-06", LocalDate.of(2026, 6, 30), null, null))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void undoRevertsInstallmentsAndDeletesPix() {
        Debt debt = fatherDebt();
        DebtInstallment installment = debt.getInstallments().get(0);
        installment.setStatus("paid");
        installment.setPaidAmount(installment.getPlannedAmount());
        installment.setPaidAt(LocalDate.of(2026, 6, 30));
        debt.setPaidInstallments(1);

        Transaction pix = new Transaction();
        Settlement settlement = new Settlement();
        settlement.setMonthKey("2026-06");
        settlement.setTransaction(pix);
        SettlementItem item = new SettlementItem();
        item.setKind(SettlementItem.KIND_DEBT_INSTALLMENT);
        item.setDebtInstallment(installment);
        settlement.getItems().add(item);

        when(settlementRepository.findByMonthKey("2026-06")).thenReturn(Optional.of(settlement));
        when(debtRepository.save(any(Debt.class))).thenAnswer(inv -> inv.getArgument(0));

        service.undo("2026-06");

        assertThat(installment.getStatus()).isEqualTo("pending");
        assertThat(installment.getPaidAmount()).isNull();
        assertThat(installment.getPaidAt()).isNull();
        assertThat(debt.getPaidInstallments()).isZero();
        verify(settlementRepository).delete(settlement);
        verify(transactionRepository).delete(pix);
    }
}
