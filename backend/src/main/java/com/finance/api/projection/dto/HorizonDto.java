package com.finance.api.projection.dto;

import java.time.LocalDate;
import java.util.List;

/**
 * "Como vou estar em 30/60/90 dias?": saldo + entradas − contas − gasto do dia
 * a dia previsto pelo orçamento.
 *
 * @param incomes entradas a receber: as da janela e as atrasadas não marcadas
 *     como recebidas (dos últimos 120 dias e não anteriores ao saldo-base)
 * @param overdueIncomes a parte de {@code incomes} que está atrasada, para a
 *     tela explicar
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
        double overdueIncomes,
        int overdueIncomeCount,
        double payments,
        int paymentCount,
        Double spending,
        List<SpendingMonthDto> spendingMonths,
        Double leftover,
        Double leftoverWithoutSpending) {}
