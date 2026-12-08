package com.finance.api.debt.dto;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;

import com.finance.api.card.Card;
import com.finance.api.debt.Debt;

public record DebtDto(
        UUID id,
        String label,
        String creditor,
        BigDecimal originalAmount,
        BigDecimal totalAmount,
        BigDecimal paidAmount,
        BigDecimal remainingAmount,
        BigDecimal projectedTotalAmount,
        BigDecimal savedAmount,
        int totalInstallments,
        int paidInstallments,
        BigDecimal monthlyAmount,
        LocalDate nextDueDate,
        LocalDate projectedPayoffDate,
        String category,
        boolean priority,
        boolean payrollDeducted,
        boolean settlement,
        UUID cardId,
        String cardName,
        List<DebtInstallmentDto> installments
) {
    public static DebtDto from(Debt debt) {
        Card card = debt.getCard();
        BigDecimal paidAmount = debt.getInstallments().stream()
                .filter(i -> !"pending".equals(i.getStatus()))
                .map(i -> i.getPaidAmount() != null ? i.getPaidAmount() : BigDecimal.ZERO)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal remainingAmount = debt.getInstallments().stream()
                .filter(i -> "pending".equals(i.getStatus()))
                .map(i -> i.getPlannedAmount() != null ? i.getPlannedAmount() : BigDecimal.ZERO)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal savedAmount = debt.getInstallments().stream()
                .filter(i -> "advanced".equals(i.getStatus()))
                .map(i -> i.getPlannedAmount()
                        .subtract(i.getPaidAmount() != null ? i.getPaidAmount() : BigDecimal.ZERO))
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        LocalDate projectedPayoffDate = debt.getInstallments().stream()
                .filter(i -> "pending".equals(i.getStatus()))
                .map(i -> i.getDueDate())
                .max(Comparator.naturalOrder())
                .orElse(null);
        return new DebtDto(
                debt.getId(),
                debt.getLabel(),
                debt.getCreditor(),
                debt.getOriginalAmount(),
                debt.getTotalAmount(),
                paidAmount,
                remainingAmount,
                paidAmount.add(remainingAmount),
                savedAmount,
                debt.getTotalInstallments(),
                debt.getPaidInstallments(),
                debt.getMonthlyAmount(),
                debt.getNextDueDate(),
                projectedPayoffDate,
                debt.getCategory(),
                debt.isPriority(),
                debt.isPayrollDeducted(),
                debt.isSettlement(),
                card != null ? card.getId() : null,
                card != null ? card.getName() : null,
                debt.getInstallments().stream().map(DebtInstallmentDto::from).toList()
        );
    }
}
