package com.finance.api.debt.dto;

import com.finance.api.debt.DebtInstallment;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;

public record DebtInstallmentDto(
        UUID id,
        int sequenceNo,
        LocalDate dueDate,
        BigDecimal plannedAmount,
        BigDecimal paidAmount,
        String status,
        LocalDate paidAt,
        UUID transactionId) {
    public static DebtInstallmentDto from(DebtInstallment installment) {
        return new DebtInstallmentDto(
                installment.getId(),
                installment.getSequenceNo(),
                installment.getDueDate(),
                installment.getPlannedAmount(),
                installment.getPaidAmount(),
                installment.getStatus(),
                installment.getPaidAt(),
                installment.getTransaction() != null
                        ? installment.getTransaction().getId()
                        : null);
    }
}
