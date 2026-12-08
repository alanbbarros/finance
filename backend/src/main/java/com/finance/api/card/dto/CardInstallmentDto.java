package com.finance.api.card.dto;

import java.math.BigDecimal;

import com.finance.api.card.CardInstallment;

public record CardInstallmentDto(String label, int remaining, BigDecimal monthly) {

    public static CardInstallmentDto from(CardInstallment installment) {
        return new CardInstallmentDto(installment.getLabel(), installment.getRemaining(), installment.getMonthly());
    }
}
