package com.finance.api.projection.dto;

import java.time.LocalDate;

/**
 * "Posso gastar agora?": o saldo de hoje menos o que vence até o próximo
 * dinheiro entrar.
 *
 * @param incomeDate data do próximo dinheiro entrando; null = nada previsto
 *     (aí o livre desconta todos os pagamentos previstos)
 * @param dueBefore pagamentos que vencem até a data do próximo dinheiro
 *     (inclusive), atrasados incluídos
 * @param free null quando o saldo de hoje é desconhecido
 */
public record FreeUntilIncomeDto(
        LocalDate incomeDate, String incomeLabel, double incomeAmount, double dueBefore, int dueCount, Double free) {}
