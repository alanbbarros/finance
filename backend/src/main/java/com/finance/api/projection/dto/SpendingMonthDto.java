package com.finance.api.projection.dto;

/**
 * Gasto do dia a dia previsto para um mês da janela.
 *
 * @param month YYYY-MM
 * @param ceiling teto do mês (soma dos envelopes do orçamento)
 * @param spent já gasto no mês (só no mês corrente)
 * @param share fração do mês coberta pela janela, a partir de hoje
 * @param borrowed o teto veio do orçamento de outro mês
 */
public record SpendingMonthDto(
        String month, double ceiling, double spent, double share, double forecast, boolean borrowed) {}
