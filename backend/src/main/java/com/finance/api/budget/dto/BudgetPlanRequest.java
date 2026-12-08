package com.finance.api.budget.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.math.BigDecimal;
import java.util.List;

public record BudgetPlanRequest(
        @NotNull List<ReceitaInput> receitas,
        @NotNull List<FixoInput> fixos,
        @NotNull List<CategoriaInput> categorias,
        @NotNull List<MetaInput> metas) {

    public record ReceitaInput(
            @NotBlank String label, @NotNull BigDecimal amount, int day, boolean recurrent) {}

    public record FixoInput(
            @NotBlank String label,
            @NotNull BigDecimal amount,
            int day,
            @NotBlank String category) {}

    public record CategoriaInput(
            @NotBlank String id,
            @NotBlank String label,
            @NotNull BigDecimal amount,
            @NotBlank String color,
            @NotBlank String icon,
            String priority) {}

    public record MetaInput(
            @NotBlank String label,
            @NotNull BigDecimal contribuicao,
            @NotNull BigDecimal target,
            @NotNull BigDecimal current) {}
}
