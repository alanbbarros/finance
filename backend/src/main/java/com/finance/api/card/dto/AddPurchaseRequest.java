package com.finance.api.card.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import java.math.BigDecimal;
import java.time.LocalDate;

/**
 * Compra parcelada no cartão. {@code date} é a data da compra e decide em qual
 * fatura cai a primeira parcela; sem ela, vale a data de hoje.
 */
public record AddPurchaseRequest(
        @NotBlank String label,
        @NotNull @Positive BigDecimal total,
        @Min(1) @Max(48) int installments,
        LocalDate date) {}
