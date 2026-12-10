package com.finance.api.projection.dto;

import java.time.LocalDate;

/**
 * A situação de hoje na Visão: o saldo em conta, quanto está livre até o
 * próximo dinheiro entrar e a projeção da janela pedida.
 *
 * @param balance saldo em conta ao fim de hoje; null quando o saldo-base é
 *     posterior a hoje (saldo desconhecido)
 */
public record ProjectionDto(LocalDate today, Double balance, FreeUntilIncomeDto freeUntilIncome, HorizonDto horizon) {}
