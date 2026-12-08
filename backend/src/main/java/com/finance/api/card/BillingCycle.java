package com.finance.api.card;

import java.time.LocalDate;

public record BillingCycle(
        LocalDate startDate,
        LocalDate closeDate,
        LocalDate dueDate
) {
}
