package com.finance.api.recurring.dto;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;

public record RecurringTransactionRequest(
        @NotBlank String label,
        @NotNull BigDecimal amount,
        @NotBlank String category,
        @Min(1) @Max(31) int dayOfMonth,
        UUID cardId,
        @NotNull LocalDate startDate,
        LocalDate endDate,
        @Min(1) Integer currentInstallment,
        @Min(1) Integer totalInstallments,
        boolean active
) {
}
