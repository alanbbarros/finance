package com.finance.api.card.dto;

import com.finance.api.card.BillingCycle;
import com.finance.api.transaction.dto.TransactionDto;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

public record CardInvoiceDto(
        LocalDate startDate,
        LocalDate closeDate,
        LocalDate dueDate,
        BigDecimal total,
        List<TransactionDto> transactions,
        List<CardInstallmentDto> installments) {
    public static CardInvoiceDto from(
            BillingCycle cycle,
            BigDecimal total,
            List<TransactionDto> transactions,
            List<CardInstallmentDto> installments) {
        return new CardInvoiceDto(
                cycle.startDate(), cycle.closeDate(), cycle.dueDate(), total, transactions, installments);
    }
}
