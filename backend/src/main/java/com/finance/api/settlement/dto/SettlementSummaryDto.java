package com.finance.api.settlement.dto;

import com.finance.api.settlement.Settlement;
import java.math.BigDecimal;
import java.time.LocalDate;

public record SettlementSummaryDto(String monthKey, LocalDate settledOn, BigDecimal totalAmount, int itemCount) {
    public static SettlementSummaryDto from(Settlement settlement) {
        return new SettlementSummaryDto(
                settlement.getMonthKey(),
                settlement.getSettledOn(),
                settlement.getTotalAmount(),
                settlement.getItems().size());
    }
}
