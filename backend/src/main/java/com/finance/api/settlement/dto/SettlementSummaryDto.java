package com.finance.api.settlement.dto;

import java.math.BigDecimal;
import java.time.LocalDate;

import com.finance.api.settlement.Settlement;

public record SettlementSummaryDto(
        String monthKey,
        LocalDate settledOn,
        BigDecimal totalAmount,
        int itemCount
) {
    public static SettlementSummaryDto from(Settlement settlement) {
        return new SettlementSummaryDto(
                settlement.getMonthKey(),
                settlement.getSettledOn(),
                settlement.getTotalAmount(),
                settlement.getItems().size()
        );
    }
}
