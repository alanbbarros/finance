package com.finance.api.card.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import java.math.BigDecimal;

public record CardRequest(
        @NotBlank String name,
        @NotBlank String color,
        @NotBlank String last4,

        @Pattern(regexp = "VISA|MASTER|ELO|AMEX|HIPER|OUTRO") String brand,

        BigDecimal creditLimit,
        @Min(1) @Max(31) int invoiceDue,
        @Min(1) @Max(31) int closeDay) {}
