package com.finance.api.recurring.dto;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;

import com.finance.api.card.Card;
import com.finance.api.recurring.RecurringTransaction;

public record RecurringTransactionDto(
        UUID id,
        String label,
        BigDecimal amount,
        String category,
        int dayOfMonth,
        UUID cardId,
        String cardName,
        LocalDate startDate,
        LocalDate endDate,
        Integer currentInstallment,
        Integer totalInstallments,
        boolean active
) {
    public static RecurringTransactionDto from(RecurringTransaction recurring) {
        Card card = recurring.getCard();
        return new RecurringTransactionDto(
                recurring.getId(),
                recurring.getLabel(),
                recurring.getAmount(),
                recurring.getCategory(),
                recurring.getDayOfMonth(),
                card != null ? card.getId() : null,
                card != null ? card.getName() : null,
                recurring.getStartDate(),
                recurring.getEndDate(),
                recurring.getCurrentInstallment(),
                recurring.getTotalInstallments(),
                recurring.isActive()
        );
    }
}
