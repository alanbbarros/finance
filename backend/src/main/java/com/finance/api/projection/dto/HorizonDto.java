package com.finance.api.projection.dto;

import java.time.LocalDate;
import java.util.List;

/**
 * "Como vou estar em 30/60/90 dias?": saldo + entradas − contas − gasto do dia
 * a dia previsto pelo orçamento.
 *
 * @param spending null = sem orçamento cadastrado
 * @param leftoverWithoutSpending sobra sem o gasto previsto, o que a tela
 *     mostra quando não há orçamento
 */
public record HorizonDto(
        LocalDate start,
        LocalDate end,
        Double balance,
        double incomes,
        int incomeCount,
        double payments,
        int paymentCount,
        Double spending,
        List<SpendingMonthDto> spendingMonths,
        Double leftover,
        Double leftoverWithoutSpending) {}
