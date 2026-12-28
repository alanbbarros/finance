package com.finance.api.transaction.dto;

import jakarta.validation.constraints.Digits;
import java.math.BigDecimal;

/**
 * Corpo opcional de {@code POST /transactions/{id}/mark-done}.
 *
 * @param amount valor que de fato entrou ou saiu, com o sinal do lançamento;
 *     sem ele, vale o valor previsto
 */
public record MarkDoneRequest(
        @Digits(integer = 10, fraction = 2) BigDecimal amount) {}
