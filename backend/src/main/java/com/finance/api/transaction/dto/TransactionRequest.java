package com.finance.api.transaction.dto;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;

public record TransactionRequest(
        @NotNull LocalDate date,
        @NotNull BigDecimal amount,
        @NotBlank String category,
        @NotBlank String label,
        @NotBlank String status,
        UUID cardId,
        Boolean thirdParty
) {
    public boolean thirdPartyFlag() {
        return Boolean.TRUE.equals(thirdParty);
    }
}
