package com.finance.api.transaction.dto;

import com.finance.api.card.Card;
import com.finance.api.transaction.Transaction;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Set;
import java.util.UUID;

public record TransactionDto(
        UUID id,
        LocalDate date,
        BigDecimal amount,
        BigDecimal invoiceInstallments,
        String category,
        String label,
        String status,
        String type,
        boolean debtPayment,
        boolean thirdParty,
        boolean settled,
        boolean editable,
        UUID cardId,
        String cardName,
        String cardColor,
        UUID recurringId) {
    public static TransactionDto from(Transaction tx) {
        return from(tx, Set.of());
    }

    public static TransactionDto from(Transaction tx, Set<UUID> settledTransactionIds) {
        return from(tx, settledTransactionIds, false);
    }

    public static TransactionDto from(Transaction tx, Set<UUID> settledTransactionIds, boolean closedInvoice) {
        Card card = tx.getCard();
        boolean settled = settledTransactionIds.contains(tx.getId());
        return new TransactionDto(
                tx.getId(),
                tx.getDate(),
                tx.getAmount(),
                tx.getInvoiceInstallments(),
                tx.getCategory(),
                tx.getLabel(),
                tx.getStatus(),
                tx.getType(),
                tx.isDebtPayment(),
                tx.isThirdParty(),
                settled,
                !settled && !closedInvoice && !tx.isSystemPayment(),
                card != null ? card.getId() : null,
                card != null ? card.getName() : null,
                card != null ? card.getColor() : null,
                tx.getRecurring() != null ? tx.getRecurring().getId() : null);
    }
}
