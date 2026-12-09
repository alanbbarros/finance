package com.finance.api.settlement;

import com.finance.api.common.NotFoundException;
import com.finance.api.debt.Debt;
import com.finance.api.debt.DebtAggregates;
import com.finance.api.debt.DebtInstallment;
import com.finance.api.debt.DebtRepository;
import com.finance.api.transaction.Transaction;
import com.finance.api.transaction.TransactionRepository;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Acerto mensal com o pai: junta as parcelas do lado dele (dividas marcadas
 * com settlement=true) e abate as compras dele feitas nos cartoes do usuario
 * (transactions third_party=true ainda nao acertadas). A confirmacao gera um
 * unico Pix no caixa e da baixa em tudo de uma vez.
 */
@Service
public class SettlementService {

    private static final DateTimeFormatter MONTH_LABEL =
            DateTimeFormatter.ofPattern("MMMM 'de' yyyy", Locale.of("pt", "BR"));

    private final SettlementRepository settlementRepository;
    private final SettlementItemRepository itemRepository;
    private final DebtRepository debtRepository;
    private final TransactionRepository transactionRepository;

    public SettlementService(
            SettlementRepository settlementRepository,
            SettlementItemRepository itemRepository,
            DebtRepository debtRepository,
            TransactionRepository transactionRepository) {
        this.settlementRepository = settlementRepository;
        this.itemRepository = itemRepository;
        this.debtRepository = debtRepository;
        this.transactionRepository = transactionRepository;
    }

    /** Parcelas pendentes do lado do pai com vencimento ate o fim do mes. */
    public List<DebtInstallment> pendingDebitInstallments(String monthKey) {
        LocalDate monthEnd = parseMonth(monthKey).atEndOfMonth();
        List<DebtInstallment> out = new ArrayList<>();
        for (Debt debt : debtRepository.findBySettlementTrue()) {
            debt.getInstallments().stream()
                    .filter(i -> "pending".equals(i.getStatus()))
                    .filter(i -> !i.getDueDate().isAfter(monthEnd))
                    .forEach(out::add);
        }
        out.sort(java.util.Comparator.comparing(DebtInstallment::getDueDate));
        return out;
    }

    /** Compras do pai nos cartoes do usuario, ainda nao incluidas em um acerto. */
    public List<Transaction> unsettledCredits(String monthKey) {
        LocalDate monthEnd = parseMonth(monthKey).atEndOfMonth();
        Set<UUID> settledIds = itemRepository.findSettledTransactionIds();
        return transactionRepository.findByThirdPartyTrueAndDateLessThanEqualOrderByDateAscIdAsc(monthEnd).stream()
                .filter(tx -> Transaction.TYPE_REGULAR.equals(tx.getType()))
                .filter(tx -> !"projected".equals(tx.getStatus()))
                .filter(tx -> !settledIds.contains(tx.getId()))
                .toList();
    }

    public Settlement findConfirmed(String monthKey) {
        return settlementRepository.findByMonthKey(monthKey).orElse(null);
    }

    public List<Settlement> listAll() {
        return settlementRepository.findAll().stream()
                .sorted(java.util.Comparator.comparing(Settlement::getMonthKey).reversed())
                .toList();
    }

    @Transactional
    public Settlement confirm(String monthKey, LocalDate date, BigDecimal adjustment, String adjustmentLabel) {
        if (settlementRepository.existsByMonthKey(monthKey)) {
            throw new IllegalArgumentException("Acerto de " + monthKey + " ja foi confirmado");
        }

        List<DebtInstallment> debits = pendingDebitInstallments(monthKey);
        List<Transaction> credits = unsettledCredits(monthKey);
        BigDecimal adjustmentValue = adjustment == null ? BigDecimal.ZERO : adjustment;
        if (debits.isEmpty() && credits.isEmpty() && adjustmentValue.signum() == 0) {
            throw new IllegalArgumentException("Nao ha itens para acertar em " + monthKey);
        }

        BigDecimal total = BigDecimal.ZERO;
        for (DebtInstallment debit : debits) {
            total = total.add(debit.getPlannedAmount());
        }
        for (Transaction credit : credits) {
            total = total.add(credit.getAmount()); // valores negativos abatem o repasse
        }
        total = total.add(adjustmentValue);

        Transaction pix = new Transaction();
        pix.setDate(date);
        pix.setAmount(total.negate());
        pix.setCategory("familia");
        pix.setLabel("Acerto com o pai - " + parseMonth(monthKey).format(MONTH_LABEL));
        pix.setStatus("done");
        pix.setType(Transaction.TYPE_SETTLEMENT);
        Transaction savedPix = transactionRepository.save(pix);

        Settlement settlement = new Settlement();
        settlement.setMonthKey(monthKey);
        settlement.setSettledOn(date);
        settlement.setTotalAmount(total);
        settlement.setTransaction(savedPix);

        int sort = 0;
        Set<Debt> touchedDebts = new LinkedHashSet<>();
        for (DebtInstallment debit : debits) {
            Debt debt = debit.getDebt();
            debit.setStatus("paid");
            debit.setPaidAmount(debit.getPlannedAmount());
            debit.setPaidAt(date);
            debit.setTransaction(savedPix);
            touchedDebts.add(debt);

            SettlementItem item = new SettlementItem();
            item.setSettlement(settlement);
            item.setKind(SettlementItem.KIND_DEBT_INSTALLMENT);
            item.setLabel(debt.getLabel() + " - parcela " + debit.getSequenceNo() + "/" + debt.getTotalInstallments());
            item.setAmount(debit.getPlannedAmount());
            item.setDebtInstallment(debit);
            item.setSort(sort++);
            settlement.getItems().add(item);
        }
        for (Transaction credit : credits) {
            SettlementItem item = new SettlementItem();
            item.setSettlement(settlement);
            item.setKind(SettlementItem.KIND_THIRD_PARTY_TX);
            item.setLabel(credit.getLabel());
            item.setAmount(credit.getAmount());
            item.setTransaction(credit);
            item.setSort(sort++);
            settlement.getItems().add(item);
        }
        if (adjustmentValue.signum() != 0) {
            SettlementItem item = new SettlementItem();
            item.setSettlement(settlement);
            item.setKind(SettlementItem.KIND_ADJUSTMENT);
            item.setLabel(adjustmentLabel == null || adjustmentLabel.isBlank() ? "Ajuste" : adjustmentLabel.trim());
            item.setAmount(adjustmentValue);
            item.setSort(sort++);
            settlement.getItems().add(item);
        }

        touchedDebts.forEach(debt -> {
            DebtAggregates.refresh(debt);
            debtRepository.save(debt);
        });

        return settlementRepository.save(settlement);
    }

    @Transactional
    public void undo(String monthKey) {
        Settlement settlement = settlementRepository
                .findByMonthKey(monthKey)
                .orElseThrow(() -> new NotFoundException("Settlement not found: " + monthKey));

        Set<Debt> touchedDebts = new LinkedHashSet<>();
        for (SettlementItem item : settlement.getItems()) {
            DebtInstallment installment = item.getDebtInstallment();
            if (installment != null) {
                installment.setStatus("pending");
                installment.setPaidAmount(null);
                installment.setPaidAt(null);
                installment.setTransaction(null);
                touchedDebts.add(installment.getDebt());
            }
        }
        touchedDebts.forEach(debt -> {
            DebtAggregates.refresh(debt);
            debtRepository.save(debt);
        });

        Transaction pix = settlement.getTransaction();
        settlementRepository.delete(settlement);
        if (pix != null) {
            transactionRepository.delete(pix);
        }
    }

    private YearMonth parseMonth(String monthKey) {
        try {
            return YearMonth.parse(monthKey);
        } catch (Exception e) {
            throw new IllegalArgumentException("monthKey invalido: " + monthKey);
        }
    }
}
