package com.finance.api.card.dto;

import com.finance.api.card.BillingCycle;
import com.finance.api.card.Card;
import com.finance.api.card.CardBillingService;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;

public record CardDto(
        UUID id,
        String name,
        String color,
        String last4,
        String brand,
        BigDecimal creditLimit,
        int invoiceDue,
        int closeDay,
        BigDecimal bill,
        boolean paid,
        BigDecimal nextBill,
        List<CardInstallmentDto> installments,
        List<CardInvoiceSummaryDto> unpaidInvoices,
        List<LocalDate> paidCloseDates,
        LocalDate legacyLastPaidCloseDate,
        boolean canChangeCycle,
        LocalDate lastClosedDate,
        CardInvoiceSummaryDto openInvoice) {

    public static CardDto from(Card card, CardBillingService billingService) {
        java.time.LocalDate today = java.time.LocalDate.now();
        BillingCycle closed = billingService.lastClosedCycle(card, today);
        BillingCycle open = billingService.openCycle(card, today);
        BigDecimal nextBill = billingService.computeBill(card, open);
        return from(
                card,
                billingService.computeBill(card, closed),
                billingService.isPaid(card, closed),
                nextBill,
                billingService.unpaidInvoices(card, closed),
                billingService.canChangeCycle(card),
                closed.closeDate(),
                new CardInvoiceSummaryDto(open.closeDate(), open.dueDate(), nextBill));
    }

    private static CardDto from(
            Card card,
            BigDecimal bill,
            boolean paid,
            BigDecimal nextBill,
            List<CardInvoiceSummaryDto> unpaidInvoices,
            boolean canChangeCycle,
            LocalDate lastClosedDate,
            CardInvoiceSummaryDto openInvoice) {
        return new CardDto(
                card.getId(),
                card.getName(),
                card.getColor(),
                card.getLast4(),
                card.getBrand(),
                card.getCreditLimit(),
                card.getInvoiceDue(),
                card.getCloseDay(),
                bill,
                paid,
                nextBill,
                card.getInstallments().stream().map(CardInstallmentDto::from).collect(Collectors.toList()),
                unpaidInvoices,
                card.getPaidInvoices().keySet().stream().sorted().toList(),
                card.getLastPaidCloseDate(),
                canChangeCycle,
                lastClosedDate,
                openInvoice);
    }
}
