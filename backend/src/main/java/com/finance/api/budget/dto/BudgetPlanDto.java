package com.finance.api.budget.dto;

import com.finance.api.budget.BudgetCategoria;
import com.finance.api.budget.BudgetFixo;
import com.finance.api.budget.BudgetMeta;
import com.finance.api.budget.BudgetPlan;
import com.finance.api.budget.BudgetReceita;
import java.math.BigDecimal;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

public record BudgetPlanDto(
        String monthKey, List<Receita> receitas, List<Fixo> fixos, List<Categoria> categorias, List<Meta> metas) {

    public record Receita(int id, String label, BigDecimal amount, int day, boolean recurrent) {}

    public record Fixo(int id, String label, BigDecimal amount, int day, String category) {}

    public record Categoria(String id, String label, BigDecimal amount, String color, String icon, String priority) {}

    public record Meta(int id, String label, BigDecimal contribuicao, BigDecimal target, BigDecimal current) {}

    public static BudgetPlanDto from(BudgetPlan plan) {
        AtomicInteger rid = new AtomicInteger(1);
        AtomicInteger fid = new AtomicInteger(1);
        AtomicInteger mid = new AtomicInteger(1);
        return new BudgetPlanDto(
                plan.getMonthKey(),
                plan.getReceitas().stream()
                        .map(r -> toReceita(rid.getAndIncrement(), r))
                        .toList(),
                plan.getFixos().stream()
                        .map(f -> toFixo(fid.getAndIncrement(), f))
                        .toList(),
                plan.getCategorias().stream().map(BudgetPlanDto::toCategoria).toList(),
                plan.getMetas().stream()
                        .map(m -> toMeta(mid.getAndIncrement(), m))
                        .toList());
    }

    private static Receita toReceita(int id, BudgetReceita r) {
        return new Receita(id, r.getLabel(), r.getAmount(), r.getDay(), r.isRecurrent());
    }

    private static Fixo toFixo(int id, BudgetFixo f) {
        return new Fixo(id, f.getLabel(), f.getAmount(), f.getDay(), f.getCategory());
    }

    private static Categoria toCategoria(BudgetCategoria c) {
        return new Categoria(
                c.getSlug(),
                c.getLabel(),
                c.getAmount(),
                c.getColor(),
                c.getIcon(),
                c.getPriority() == null ? "flexivel" : c.getPriority());
    }

    private static Meta toMeta(int id, BudgetMeta m) {
        return new Meta(id, m.getLabel(), m.getContribuicao(), m.getTarget(), m.getCurrent());
    }
}
