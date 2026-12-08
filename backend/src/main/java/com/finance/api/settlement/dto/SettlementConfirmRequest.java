package com.finance.api.settlement.dto;

import java.math.BigDecimal;
import java.time.LocalDate;

import jakarta.validation.constraints.NotNull;

public record SettlementConfirmRequest(
        @NotNull LocalDate date,
        BigDecimal adjustment,
        String adjustmentLabel
) {
}
