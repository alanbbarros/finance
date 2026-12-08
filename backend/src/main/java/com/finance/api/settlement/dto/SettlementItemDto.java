package com.finance.api.settlement.dto;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;

import com.finance.api.debt.DebtInstallment;
import com.finance.api.settlement.SettlementItem;
import com.finance.api.transaction.Transaction;

public record SettlementItemDto(
        String kind,
        String label,
        BigDecimal amount,
        LocalDate date,
        UUID debtInstallmentId,
        UUID transactionId,
        String cardName,
        String cardColor
) {
    public static SettlementItemDto fromItem(SettlementItem item, LocalDate fallbackDate) {
        DebtInstallment installment = item.getDebtInstallment();
        Transaction tx = item.getTransaction();
        LocalDate date = installment != null ? installment.getDueDate()
                : tx != null ? tx.getDate()
                : fallbackDate;
        return new SettlementItemDto(
                item.getKind(),
                item.getLabel(),
                item.getAmount(),
                date,
                installment != null ? installment.getId() : null,
                tx != null ? tx.getId() : null,
                tx != null && tx.getCard() != null ? tx.getCard().getName() : null,
                tx != null && tx.getCard() != null ? tx.getCard().getColor() : null
        );
    }

    public static SettlementItemDto fromDebit(DebtInstallment installment) {
        return new SettlementItemDto(
                SettlementItem.KIND_DEBT_INSTALLMENT,
                installment.getDebt().getLabel() + " - parcela "
                        + installment.getSequenceNo() + "/" + installment.getDebt().getTotalInstallments(),
                installment.getPlannedAmount(),
                installment.getDueDate(),
                installment.getId(),
                null,
                null,
                null
        );
    }

    public static SettlementItemDto fromCredit(Transaction tx) {
        return new SettlementItemDto(
                SettlementItem.KIND_THIRD_PARTY_TX,
                tx.getLabel(),
                tx.getAmount(),
                tx.getDate(),
                null,
                tx.getId(),
                tx.getCard() != null ? tx.getCard().getName() : null,
                tx.getCard() != null ? tx.getCard().getColor() : null
        );
    }
}
