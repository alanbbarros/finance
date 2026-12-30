package com.finance.api.card;

import com.finance.api.card.dto.CardInvoiceSummaryDto;
import com.finance.api.transaction.Transaction;
import com.finance.api.transaction.TransactionRepository;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.TreeMap;
import java.util.stream.IntStream;
import org.springframework.stereotype.Service;

@Service
public class CardBillingService {

    private final TransactionRepository transactionRepository;

    public CardBillingService(TransactionRepository transactionRepository) {
        this.transactionRepository = transactionRepository;
    }

    public BillingCycle currentCycle(Card card, LocalDate ref) {
        LocalDate close = dateInMonth(ref, card.getCloseDay());
        if (ref.getDayOfMonth() > card.getCloseDay()) {
            close = dateInMonth(ref.plusMonths(1), card.getCloseDay());
        }
        return cycleForCloseDate(card, close);
    }

    public BillingCycle lastClosedCycle(Card card, LocalDate ref) {
        LocalDate close = dateInMonth(ref, card.getCloseDay());
        if (close.isAfter(ref)) {
            close = dateInMonth(ref.minusMonths(1), card.getCloseDay());
        }
        return cycleForCloseDate(card, close);
    }

    public BillingCycle nextCycle(Card card, LocalDate ref) {
        return cycleForCloseDate(
                card, dateInMonth(currentCycle(card, ref).closeDate().plusMonths(1), card.getCloseDay()));
    }

    public BillingCycle openCycle(Card card, LocalDate today) {
        BillingCycle current = currentCycle(card, today);
        return current.closeDate().equals(today) ? nextCycle(card, today) : current;
    }

    public BigDecimal computeBill(Card card, BillingCycle cycle) {
        BigDecimal paidAmount = card.getPaidInvoices().get(cycle.closeDate());
        if (paidAmount != null) return paidAmount;
        BigDecimal transactions = invoiceTransactions(card, cycle).stream()
                .filter(t -> t.getAmount().signum() < 0)
                .map(t -> t.getAmount().abs())
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        return transactions.add(installmentsTotal(card, cycle));
    }

    /** A parte da fatura que vem de compras parceladas. */
    public BigDecimal installmentsTotal(Card card, BillingCycle cycle) {
        return installmentsInCycle(card, cycle).stream()
                .map(CardInstallment::getMonthly)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
    }

    /** Faturas em que caem as {@code count} parcelas de uma compra, a partir da primeira. */
    public List<BillingCycle> installmentCycles(Card card, BillingCycle first, int count) {
        YearMonth firstMonth = YearMonth.from(first.closeDate());
        return IntStream.range(0, count)
                .mapToObj(n -> cycleForCloseDate(
                        card, dateInMonth(firstMonth.plusMonths(n).atDay(1), card.getCloseDay())))
                .toList();
    }

    public List<CardInstallment> installmentsInCycle(Card card, BillingCycle cycle) {
        return card.getInstallments().stream()
                .filter(installment -> {
                    long offset = ChronoUnit.MONTHS.between(
                            YearMonth.from(installment.getFirstCloseDate()), YearMonth.from(cycle.closeDate()));
                    return offset >= 0 && offset < installment.getInstallmentCount();
                })
                .toList();
    }

    public List<CardInvoiceSummaryDto> unpaidInvoices(Card card, BillingCycle lastClosed) {
        var totals = new TreeMap<LocalDate, BigDecimal>();
        for (Transaction transaction :
                transactionRepository.findByCardAndDateLessThanEqualOrderByDateAscIdAsc(card, lastClosed.closeDate())) {
            if (transaction.getAmount().signum() < 0) {
                LocalDate close = currentCycle(card, transaction.getDate()).closeDate();
                totals.merge(close, transaction.getAmount().negate(), BigDecimal::add);
            }
        }
        for (CardInstallment installment : card.getInstallments()) {
            YearMonth first = YearMonth.from(installment.getFirstCloseDate());
            YearMonth through = YearMonth.from(lastClosed.closeDate());
            for (int n = 0;
                    n < installment.getInstallmentCount()
                            && !first.plusMonths(n).isAfter(through);
                    n++) {
                LocalDate close = dateInMonth(first.plusMonths(n).atDay(1), card.getCloseDay());
                totals.merge(close, installment.getMonthly(), BigDecimal::add);
            }
        }
        return totals.entrySet().stream()
                .filter(entry -> entry.getValue().signum() > 0)
                .map(entry -> new CardInvoiceSummaryDto(
                        entry.getKey(), cycleForCloseDate(card, entry.getKey()).dueDate(), entry.getValue()))
                .filter(invoice -> !isPaid(card, invoice.closeDate()) && !isLegacyUnverified(card, invoice.closeDate()))
                .toList();
    }

    public List<Transaction> invoiceTransactions(Card card, BillingCycle cycle) {
        return transactionRepository.findByCardAndDateBetweenOrderByDateAscIdAsc(
                card, cycle.startDate(), cycle.closeDate());
    }

    public boolean isPaid(Card card, BillingCycle cycle) {
        return isPaid(card, cycle.closeDate());
    }

    private boolean isPaid(Card card, LocalDate closeDate) {
        return card.getPaidInvoices().containsKey(closeDate) || closeDate.equals(card.getLastPaidCloseDate());
    }

    public boolean isLegacyUnverified(Card card, LocalDate closeDate) {
        return card.getLastPaidCloseDate() != null && closeDate.isBefore(card.getLastPaidCloseDate());
    }

    /** Fatura paga ou histórica sem conferência: não recebe lançamentos nem parcelas novas. */
    public boolean isProtected(Card card, BillingCycle cycle) {
        return isPaid(card, cycle) || isLegacyUnverified(card, cycle.closeDate());
    }

    public boolean canChangeCycle(Card card) {
        return card.getLastPaidCloseDate() == null
                && card.getPaidInvoices().isEmpty()
                && card.getInstallments().isEmpty()
                && !transactionRepository.existsByCard(card);
    }

    private BillingCycle cycleForCloseDate(Card card, LocalDate close) {
        LocalDate previousClose = dateInMonth(close.minusMonths(1), card.getCloseDay());
        LocalDate start = previousClose.plusDays(1);
        LocalDate due = dateInMonth(close, card.getInvoiceDue());
        if (card.getInvoiceDue() <= card.getCloseDay()) {
            due = dateInMonth(close.plusMonths(1), card.getInvoiceDue());
        }
        return new BillingCycle(start, close, due);
    }

    private LocalDate dateInMonth(LocalDate ref, int day) {
        YearMonth ym = YearMonth.from(ref);
        return ym.atDay(Math.min(day, ym.lengthOfMonth()));
    }
}
