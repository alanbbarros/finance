package com.finance.api.debt.dto;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;

public record DebtRequest(
        @NotBlank String label,
        @NotBlank String creditor,
        @Positive BigDecimal originalAmount,
        @NotNull BigDecimal totalAmount,
        @Min(1) int totalInstallments,
        @Min(0) int paidInstallments,
        @NotNull BigDecimal monthlyAmount,
        @NotNull LocalDate nextDueDate,
        @NotBlank String category,
        boolean priority,
        boolean payrollDeducted,
        boolean settlement,
        UUID cardId) {}
