package com.finance.api.projection.dto;

import java.time.LocalDate;
import java.util.List;

/**
 * A situação de hoje na Visão: o saldo em conta, quanto está livre até o
 * próximo dinheiro entrar e a projeção da janela pedida.
 *
 * @param balance saldo em conta ao fim de hoje; null quando o saldo-base é
 *     posterior a hoje (saldo desconhecido)
 * @param pendingConfirmations lançamentos atrasados ainda não marcados como
 *     feitos (do mais antigo ao mais novo), para perguntar se já caíram/saíram
 */
public record ProjectionDto(
        LocalDate today,
        Double balance,
        FreeUntilIncomeDto freeUntilIncome,
        HorizonDto horizon,
        List<PendingConfirmationDto> pendingConfirmations) {}
