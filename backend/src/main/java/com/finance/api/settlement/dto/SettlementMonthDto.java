package com.finance.api.settlement.dto;

import com.finance.api.debt.DebtInstallment;
import com.finance.api.settlement.Settlement;
import com.finance.api.transaction.Transaction;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public record SettlementMonthDto(
        String monthKey,
        String status,
        LocalDate settledOn,
        BigDecimal totalDebits,
        BigDecimal totalCredits,
        BigDecimal total,
        UUID transactionId,
        List<SettlementItemDto> items) {
    public static SettlementMonthDto preview(String monthKey, List<DebtInstallment> debits, List<Transaction> credits) {
        List<SettlementItemDto> items = new java.util.ArrayList<>();
        debits.forEach(d -> items.add(SettlementItemDto.fromDebit(d)));
        credits.forEach(c -> items.add(SettlementItemDto.fromCredit(c)));
        return build(monthKey, "preview", null, null, items);
    }

    public static SettlementMonthDto confirmed(Settlement settlement) {
        List<SettlementItemDto> items = settlement.getItems().stream()
                .map(item -> SettlementItemDto.fromItem(item, settlement.getSettledOn()))
                .toList();
        return build(
                settlement.getMonthKey(),
                "confirmed",
                settlement.getSettledOn(),
                settlement.getTransaction() != null
                        ? settlement.getTransaction().getId()
                        : null,
                items);
    }

    private static SettlementMonthDto build(
            String monthKey, String status, LocalDate settledOn, UUID transactionId, List<SettlementItemDto> items) {
        BigDecimal debits = items.stream()
                .map(SettlementItemDto::amount)
                .filter(a -> a.signum() > 0)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal credits = items.stream()
                .map(SettlementItemDto::amount)
                .filter(a -> a.signum() < 0)
                .reduce(BigDecimal.ZERO, BigDecimal::add)
                .abs();
        return new SettlementMonthDto(
                monthKey, status, settledOn, debits, credits, debits.subtract(credits), transactionId, items);
    }
}
