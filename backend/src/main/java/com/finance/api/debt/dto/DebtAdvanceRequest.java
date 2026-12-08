package com.finance.api.debt.dto;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;

public record DebtAdvanceRequest(
        @NotEmpty List<UUID> installmentIds,
        @NotNull BigDecimal paidAmount,
        @NotNull LocalDate date
) {
}
