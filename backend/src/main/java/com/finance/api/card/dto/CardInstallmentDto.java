package com.finance.api.card.dto;

import com.finance.api.card.CardInstallment;
import java.math.BigDecimal;
import java.time.LocalDate;

/**
 * Compra parcelada no cartão: {@code installmentCount} parcelas de {@code
 * monthly}, a primeira na fatura que fecha em {@code firstCloseDate}.
 */
public record CardInstallmentDto(
        String label, int remaining, BigDecimal monthly, LocalDate firstCloseDate, int installmentCount) {

    public static CardInstallmentDto from(CardInstallment installment) {
        return new CardInstallmentDto(
                installment.getLabel(),
                installment.getRemaining(),
                installment.getMonthly(),
                installment.getFirstCloseDate(),
                installment.getInstallmentCount());
    }
}
