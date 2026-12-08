package com.finance.api.card.dto;

import java.math.BigDecimal;
import java.time.LocalDate;

public record CardInvoiceSummaryDto(LocalDate closeDate, LocalDate dueDate, BigDecimal total) {
}
