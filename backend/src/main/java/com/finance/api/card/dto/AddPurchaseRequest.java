package com.finance.api.card.dto;

import java.math.BigDecimal;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;

public record AddPurchaseRequest(
        @NotBlank String label,
        @NotNull @Positive BigDecimal total,
        @Min(1) @Max(48) int installments
) {
}
