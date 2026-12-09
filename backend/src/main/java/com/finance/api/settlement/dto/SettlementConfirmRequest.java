package com.finance.api.settlement.dto;

import jakarta.validation.constraints.NotNull;
import java.math.BigDecimal;
import java.time.LocalDate;

public record SettlementConfirmRequest(@NotNull LocalDate date, BigDecimal adjustment, String adjustmentLabel) {}
