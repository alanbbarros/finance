package com.finance.api.projection;

import com.finance.api.balance.CashBalanceRepository.BalanceReference;
import com.finance.api.budget.dto.BudgetPlanDto;
import com.finance.api.card.dto.CardDto;
import com.finance.api.card.dto.CardInstallmentDto;
import com.finance.api.card.dto.CardInvoiceSummaryDto;
import com.finance.api.debt.dto.DebtDto;
import com.finance.api.debt.dto.DebtInstallmentDto;
import com.finance.api.projection.dto.FreeUntilIncomeDto;
import com.finance.api.projection.dto.HorizonDto;
import com.finance.api.projection.dto.PendingConfirmationDto;
import com.finance.api.projection.dto.ProjectionDto;
import com.finance.api.projection.dto.SpendingMonthDto;
import com.finance.api.transaction.dto.TransactionDto;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

/**
 * "Quanto do meu dinheiro está livre?" — o cálculo da tela Visão, que antes
 * morava no Angular (horizon.ts e as funções que o alimentam), para o bot e a
 * tela darem a mesma resposta:
 *
 * <ol>
 *   <li>Livre até o próximo salário: o saldo de hoje menos tudo que vence até
 *       o dia em que entra o próximo dinheiro. Salário que ainda não caiu não
 *       conta.
 *   <li>Sobra projetada na janela (30/60/90 dias): saldo + entradas a receber
 *       − contas e faturas conhecidas − o gasto do dia a dia que o orçamento
 *       prevê e que ainda não aconteceu. Entrada atrasada e não marcada como
 *       recebida (dos últimos {@value #OVERDUE_INCOME_LOOKBACK_DAYS} dias, e
 *       não anterior ao saldo-base) conta como a receber: ou o dinheiro caiu
 *       e falta marcar, ou ainda vai cair.
 * </ol>
 *
 * <p>Junto vai a lista do que está atrasado e não foi marcado como feito
 * (entradas da mesma janela e contas da conta), para a tela e o bot
 * perguntarem "recebeu?"/"pagou?".
 *
 * <p>Funções puras sobre os mesmos DTOs que a API entrega ao front. As contas
 * usam {@code double} e arredondam como o JavaScript fazia ({@link Math#round}
 * tem a mesma regra de desempate), para o resultado ser idêntico ao centavo;
 * os testes de referência em {@code src/test/resources/projection} garantem.
 */
final class ProjectionCalculator {

    /** Janela de "contas até o próximo dinheiro" (o dashboard usava 120 dias). */
    static final int FREE_UNTIL_INCOME_HORIZON_DAYS = 120;

    /**
     * Até quantos dias para trás uma entrada atrasada e não marcada ainda conta
     * como a receber na projeção (e é perguntada). Mais antiga que isso, foi
     * esquecida e não infla a projeção para sempre. São os mesmos 120 dias da
     * janela de pagamentos do Livre, olhando para trás: o agrupamento de
     * atrasados não tem corte no passado. Ver {@link #overdueIncomeSince}.
     */
    static final int OVERDUE_INCOME_LOOKBACK_DAYS = 120;

    static final String CONFIRM_INCOME = "income";
    static final String CONFIRM_PAYMENT = "payment";

    private static final String DONE = "done";
    private static final String PROJECTED = "projected";
    private static final String PENDING = "pending";
    private static final String REGULAR = "regular";

    private ProjectionCalculator() {}

    record Inputs(
            LocalDate today,
            BalanceReference reference,
            List<TransactionDto> transactions,
            List<CardDto> cards,
            List<DebtDto> debts,
            List<BudgetPlanDto> budgetPlans) {}

    /** Movimento de caixa: um lançamento ou o vencimento previsto de uma fatura. */
    private record Event(
            String id,
            LocalDate date,
            double amount,
            String category,
            String label,
            String status,
            String type,
            boolean thirdParty,
            UUID cardId,
            UUID recurringId) {

        boolean done() {
            return DONE.equals(status);
        }

        boolean cash() {
            return cardId == null;
        }
    }

    private record PlannedMonth(YearMonth month, double ceiling) {}

    /** Teto de um mês e se ele veio do orçamento de outro mês. */
    private record Ceiling(double amount, boolean borrowed) {}

    /** Um pagamento que sai da conta: lançamento agendado, fatura ou parcela de dívida. */
    private record Payable(LocalDate date, double amount, boolean late) {}

    private static final class UpcomingGroup {
        final boolean late;
        LocalDate date;
        int count;
        double total;

        UpcomingGroup(boolean late, LocalDate date) {
            this.late = late;
            this.date = date;
        }
    }

    private record Due(double total, int count) {}

    static ProjectionDto compute(Inputs in, int days) {
        List<Event> transactions =
                in.transactions().stream().map(ProjectionCalculator::toEvent).toList();
        List<Event> events = new ArrayList<>(transactions);
        events.addAll(projectedInvoices(in.cards(), in.today(), transactions));
        Set<String> debtTx = debtTransactionIds(in.debts(), in.transactions());
        LocalDate overdueSince = overdueIncomeSince(in.today(), in.reference());

        Double balance = balanceToday(events, in.today(), in.reference());
        FreeUntilIncomeDto free = freeUntilNextIncome(
                balance,
                events,
                upcomingPayments(events, in.debts(), debtTx, in.today(), FREE_UNTIL_INCOME_HORIZON_DAYS),
                in.today());
        HorizonDto horizon = projectHorizon(
                balance,
                events,
                transactions,
                debtTx,
                upcomingPayments(events, in.debts(), debtTx, in.today(), days),
                plans(in.budgetPlans()),
                in.today(),
                overdueSince,
                days);
        return new ProjectionDto(
                in.today(),
                balance,
                free,
                horizon,
                pendingConfirmations(in.transactions(), debtTx, in.today(), overdueSince));
    }

    // ─── Entradas ─────────────────────────────────────────────────────────────

    private static Event toEvent(TransactionDto t) {
        return new Event(
                Objects.toString(t.id(), null),
                t.date(),
                number(t.amount()),
                t.category(),
                t.label(),
                t.status(),
                t.type() == null ? REGULAR : t.type(),
                t.thirdParty(),
                t.cardId(),
                t.recurringId());
    }

    /**
     * Teto do dia a dia de cada mês: a soma dos envelopes do orçamento. Plano
     * com mês inválido (gravado antes de o controller validar o mês) fica de
     * fora, em vez de derrubar a projeção inteira.
     */
    private static List<PlannedMonth> plans(List<BudgetPlanDto> budgetPlans) {
        List<PlannedMonth> out = new ArrayList<>();
        for (BudgetPlanDto p : budgetPlans) {
            YearMonth month = monthOf(p.monthKey());
            if (month == null) continue;
            double sum = 0;
            if (p.categorias() != null) {
                for (BudgetPlanDto.Categoria c : p.categorias()) sum += number(c.amount());
            }
            out.add(new PlannedMonth(month, round(sum)));
        }
        return out;
    }

    private static YearMonth monthOf(String monthKey) {
        if (monthKey == null) return null;
        try {
            return YearMonth.parse(monthKey);
        } catch (DateTimeParseException e) {
            return null;
        }
    }

    /**
     * Lançamentos que pagaram parcela de dívida. A marca no lançamento cobre a dívida excluída, que não tem mais
     * parcelas para consultar: o que foi pago continua não sendo gasto do dia a dia.
     */
    private static Set<String> debtTransactionIds(List<DebtDto> debts, List<TransactionDto> transactions) {
        Set<String> out = new HashSet<>();
        for (TransactionDto t : transactions) {
            if (t.debtPayment() && t.id() != null) out.add(t.id().toString());
        }
        for (DebtDto debt : debts) {
            for (DebtInstallmentDto inst : installments(debt)) {
                if (inst.transactionId() != null) out.add(inst.transactionId().toString());
            }
        }
        return out;
    }

    // ─── Faturas previstas (projections.ts) ───────────────────────────────────

    /**
     * Para cada cartão, o pagamento da fatura fechada (se ainda não paga), o da
     * fatura em acumulação e o das faturas seguintes (compras já lançadas e
     * parcelas que caem nos próximos ciclos), cada um no seu vencimento.
     */
    private static List<Event> projectedInvoices(List<CardDto> cards, LocalDate today, List<Event> transactions) {
        List<Event> out = new ArrayList<>();
        for (CardDto card : cards) {
            LocalDate close = dateInMonth(today.getYear(), today.getMonthValue() - 1, card.closeDay());
            if (close.isAfter(today)) {
                close = dateInMonth(today.getYear(), today.getMonthValue() - 2, card.closeDay());
            }

            if (card.unpaidInvoices() != null) {
                for (CardInvoiceSummaryDto invoice : card.unpaidInvoices()) {
                    out.add(invoiceEvent(card, invoice.dueDate(), number(invoice.total()), invoice.closeDate()));
                }
            } else if (!card.paid() && number(card.bill()) > 0) {
                LocalDate due = dueDateFor(close, card.closeDay(), card.invoiceDue());
                out.add(invoiceEvent(card, due, number(card.bill()), due));
            }

            LocalDate nextClose = dateInMonth(close.getYear(), close.getMonthValue(), card.closeDay());
            CardInvoiceSummaryDto open = card.openInvoice();
            if (open != null && number(open.total()) > 0) {
                out.add(invoiceEvent(card, open.dueDate(), number(open.total()), open.closeDate()));
            } else if (number(card.nextBill()) > 0) {
                LocalDate due = dueDateFor(nextClose, card.closeDay(), card.invoiceDue());
                out.add(invoiceEvent(card, due, number(card.nextBill()), due));
            }

            // Ciclos seguintes: o que já está no cartão para eles (compras lançadas e parcelas).
            LocalDate openClose = open != null && open.closeDate() != null ? open.closeDate() : nextClose;
            Set<LocalDate> paid = card.paidCloseDates() == null ? Set.of() : new HashSet<>(card.paidCloseDates());
            Map<LocalDate, long[]> later = new LinkedHashMap<>();
            Map<LocalDate, LocalDate> laterDue = new LinkedHashMap<>();
            for (Event tx : transactions) {
                if (!Objects.equals(tx.cardId(), card.id()) || tx.amount() >= 0 || tx.date() == null) continue;
                LocalDate cycleClose = invoiceCycleClose(card, tx.date());
                if (!cycleClose.isAfter(openClose) || paid.contains(cycleClose)) continue;
                later.computeIfAbsent(cycleClose, k -> new long[1])[0] += cents(-tx.amount());
                laterDue.putIfAbsent(cycleClose, dueDateForClose(card, cycleClose));
            }
            List<CardInstallmentDto> installments = card.installments() == null ? List.of() : card.installments();
            for (CardInstallmentDto installment : installments) {
                LocalDate first = installment.firstCloseDate();
                if (first == null) continue;
                for (int n = 0; n < installment.installmentCount(); n++) {
                    LocalDate cycleClose = dateInMonth(first.getYear(), first.getMonthValue() - 1 + n, card.closeDay());
                    if (!cycleClose.isAfter(openClose) || paid.contains(cycleClose)) continue;
                    later.computeIfAbsent(cycleClose, k -> new long[1])[0] += cents(number(installment.monthly()));
                    laterDue.putIfAbsent(cycleClose, dueDateForClose(card, cycleClose));
                }
            }
            for (Map.Entry<LocalDate, long[]> entry : later.entrySet()) {
                long cents = entry.getValue()[0];
                if (cents > 0) {
                    out.add(invoiceEvent(card, laterDue.get(entry.getKey()), cents / 100.0, entry.getKey()));
                }
            }
        }
        return out;
    }

    private static Event invoiceEvent(CardDto card, LocalDate due, double amount, LocalDate closeDate) {
        return new Event(
                "virtual:invoice:" + card.id() + ":" + closeDate,
                due,
                -amount,
                "cartao",
                "Fatura " + card.name(),
                "scheduled",
                REGULAR,
                false,
                null,
                null);
    }

    /** {@code new Date(year, monthIndex, min(day, último dia))}, com o mês normalizado como no JS. */
    private static LocalDate dateInMonth(int year, int monthIndex, int day) {
        YearMonth month = YearMonth.of(year, 1).plusMonths(monthIndex);
        return month.atDay(Math.min(day, month.lengthOfMonth()));
    }

    private static LocalDate dueDateFor(LocalDate close, int closeDay, int invoiceDue) {
        int dueMonth = invoiceDue <= closeDay ? close.getMonthValue() : close.getMonthValue() - 1;
        return dateInMonth(close.getYear(), dueMonth, invoiceDue);
    }

    /** Fechamento da fatura em que cai uma compra feita em {@code date} (dia do fechamento incluso). */
    private static LocalDate invoiceCycleClose(CardDto card, LocalDate date) {
        LocalDate sameMonth = dateInMonth(date.getYear(), date.getMonthValue() - 1, card.closeDay());
        return date.isAfter(sameMonth) ? dateInMonth(date.getYear(), date.getMonthValue(), card.closeDay()) : sameMonth;
    }

    private static LocalDate dueDateForClose(CardDto card, LocalDate closeDate) {
        return dueDateFor(closeDate, card.closeDay(), card.invoiceDue());
    }

    // ─── Saldo de hoje (cash-timeline.ts) ─────────────────────────────────────

    /**
     * Saldo em conta ao fim de hoje: o saldo-base mais o que já foi realizado
     * desde ele. Sem saldo-base, a soma de tudo que foi realizado. Com o
     * saldo-base marcado para depois de hoje, o saldo é desconhecido (null).
     */
    private static Double balanceToday(List<Event> events, LocalDate today, BalanceReference reference) {
        LocalDate referenceDate = reference == null ? null : reference.date();
        if (referenceDate != null && referenceDate.isAfter(today)) return null;
        long recorded = referenceDate != null && referenceDate.isBefore(today) ? cents(number(reference.amount())) : 0;
        if (referenceDate != null && referenceDate.isEqual(today)) recorded = cents(number(reference.amount()));
        for (Event event : events) {
            if (!event.cash() || !event.done() || event.date().isAfter(today)) continue;
            if (referenceDate != null && event.date().isBefore(referenceDate)) continue;
            recorded += cents(event.amount());
        }
        return recorded / 100.0;
    }

    // ─── Próximos pagamentos (timeline-lenses.ts) ─────────────────────────────

    /**
     * Pagamentos que saem da conta até {@code horizonDays} dias à frente: os
     * atrasados num grupo só, depois um grupo por data de vencimento.
     */
    private static List<UpcomingGroup> upcomingPayments(
            List<Event> events, List<DebtDto> debts, Set<String> debtTx, LocalDate today, int horizonDays) {
        LocalDate horizon = today.plusDays(horizonDays);
        List<Payable> payable = new ArrayList<>();
        for (Event event : events) {
            if (!event.cash() || "balance_adjustment".equals(event.type())) continue;
            if (debtTx.contains(event.id()) || event.thirdParty() || event.done()) continue;
            if (event.amount() < 0 && !event.date().isAfter(horizon)) {
                payable.add(
                        new Payable(event.date(), event.amount(), event.date().isBefore(today)));
            }
        }
        for (DebtDto debt : debts) {
            // Consignado, acerto e cartão não saem da conta como parcela.
            boolean fromAccount = !debt.payrollDeducted() && !debt.settlement() && debt.cardId() == null;
            if (!fromAccount) continue;
            for (DebtInstallmentDto inst : installments(debt)) {
                if (!PENDING.equals(inst.status())) continue;
                double amount = -number(inst.plannedAmount());
                if (amount < 0 && !inst.dueDate().isAfter(horizon)) {
                    payable.add(
                            new Payable(inst.dueDate(), amount, inst.dueDate().isBefore(today)));
                }
            }
        }
        payable.sort(Comparator.comparing(Payable::date).thenComparingDouble(Payable::amount));

        Map<String, UpcomingGroup> groups = new LinkedHashMap<>();
        for (Payable item : payable) {
            String key = item.late() ? "late" : item.date().toString();
            UpcomingGroup group = groups.computeIfAbsent(key, k -> new UpcomingGroup(item.late(), item.date()));
            group.count += 1;
            group.total = (cents(group.total) + cents(item.amount())) / 100.0;
            if (item.late() && item.date().isBefore(group.date)) group.date = item.date();
        }
        List<UpcomingGroup> out = new ArrayList<>(groups.values());
        out.sort(Comparator.comparing((UpcomingGroup g) -> !g.late).thenComparing(g -> g.date));
        return out;
    }

    /** Total devido nos grupos até {@code limit} (inclusive). Atrasados sempre entram. */
    private static Due dueUntil(List<UpcomingGroup> groups, LocalDate limit) {
        double total = 0;
        int count = 0;
        for (UpcomingGroup g : groups) {
            if (!g.late && limit != null && g.date.isAfter(limit)) continue;
            total += -g.total;
            count += g.count;
        }
        return new Due(round(total), count);
    }

    // ─── Livre e projeção (horizon.ts) ────────────────────────────────────────

    /** Dinheiro entrando de verdade e ainda não marcado: fora repasses, terceiros, cartão e o já realizado. */
    private static boolean isUnconfirmedIncome(Event e) {
        return e.amount() > 0
                && !e.done()
                && REGULAR.equals(e.type())
                && !e.thirdParty()
                && e.cash()
                && e.date() != null;
    }

    /** Entrada a receber de hoje em diante: o "próximo dinheiro" do Livre e as entradas da janela. */
    private static boolean isPendingIncome(Event e, LocalDate today) {
        return isUnconfirmedIncome(e) && !e.date().isBefore(today);
    }

    /**
     * Data mais antiga em que uma entrada atrasada ainda conta: {@value
     * #OVERDUE_INCOME_LOOKBACK_DAYS} dias atrás ou a data do saldo-base, o que
     * for mais recente. Antes do saldo-base, o dinheiro que caiu já está nele
     * (o saldo de hoje parte dele e ignora o que é anterior); contar a entrada
     * de novo inflaria a projeção.
     */
    private static LocalDate overdueIncomeSince(LocalDate today, BalanceReference reference) {
        LocalDate since = today.minusDays(OVERDUE_INCOME_LOOKBACK_DAYS);
        LocalDate base = reference == null ? null : reference.date();
        return base != null && base.isAfter(since) ? base : since;
    }

    /**
     * Entrada que já devia ter caído e não foi marcada como recebida, a partir
     * de {@code since} (ver {@link #overdueIncomeSince}). Fica fora do saldo e
     * do Livre (o dinheiro não está confirmado na conta), mas entra na
     * projeção como a receber.
     */
    private static boolean isOverdueIncome(Event e, LocalDate today, LocalDate since) {
        return isUnconfirmedIncome(e) && e.date().isBefore(today) && !e.date().isBefore(since);
    }

    /**
     * Conta atrasada e não marcada como paga que dá para marcar como feita
     * ({@code POST /transactions/{id}/mark-done}): lançamento comum da conta,
     * fora terceiros e parcelas de dívida. Faturas, parcelas e acerto têm
     * fluxo próprio (Cartões, Dívidas, Acerto). O desconto no Livre e na
     * projeção não muda: atrasado sempre entra.
     */
    private static boolean isOverduePayment(Event e, Set<String> debtTx, LocalDate today) {
        return e.amount() < 0
                && !e.done()
                && REGULAR.equals(e.type())
                && !e.thirdParty()
                && e.cash()
                && !debtTx.contains(e.id())
                && e.date() != null
                && e.date().isBefore(today);
    }

    /**
     * Lançamentos atrasados que ainda não foram marcados como feitos, do mais
     * antigo para o mais novo: as entradas que a projeção conta como a receber
     * e as contas. Nome neutro de canal: a Visão pergunta "Recebeu?"/"Pagou?"
     * e o bot vai perguntar o mesmo.
     */
    private static List<PendingConfirmationDto> pendingConfirmations(
            List<TransactionDto> transactions, Set<String> debtTx, LocalDate today, LocalDate overdueSince) {
        List<PendingConfirmationDto> out = new ArrayList<>();
        for (TransactionDto t : transactions) {
            if (t.id() == null) continue;
            Event e = toEvent(t);
            String kind = isOverdueIncome(e, today, overdueSince)
                    ? CONFIRM_INCOME
                    : isOverduePayment(e, debtTx, today) ? CONFIRM_PAYMENT : null;
            if (kind != null) out.add(new PendingConfirmationDto(t.id(), kind, e.date(), e.label(), e.amount()));
        }
        out.sort(Comparator.comparing(PendingConfirmationDto::date)
                .thenComparing(c -> !CONFIRM_INCOME.equals(c.kind()))
                .thenComparing(PendingConfirmationDto::label, Comparator.nullsLast(Comparator.naturalOrder())));
        return out;
    }

    private static FreeUntilIncomeDto freeUntilNextIncome(
            Double balance, List<Event> events, List<UpcomingGroup> upcoming, LocalDate today) {
        Event next = events.stream()
                .filter(e -> isPendingIncome(e, today))
                .sorted(Comparator.comparing(Event::date))
                .findFirst()
                .orElse(null);
        Due due = dueUntil(upcoming, next == null ? null : next.date());
        return new FreeUntilIncomeDto(
                next == null ? null : next.date(),
                next == null ? null : next.label(),
                next == null ? 0 : next.amount(),
                due.total(),
                due.count(),
                balance == null ? null : round(balance - due.total()));
    }

    /** Orçamento do mês; meses sem plano herdam o mais recente anterior (ou o primeiro posterior). */
    private static Ceiling ceilingFor(List<PlannedMonth> plans, YearMonth month) {
        List<PlannedMonth> usable = plans.stream()
                .filter(p -> p.ceiling() > 0)
                .sorted(Comparator.comparing(PlannedMonth::month))
                .toList();
        if (usable.isEmpty()) return null;
        for (PlannedMonth p : usable) {
            if (p.month().equals(month)) return new Ceiling(p.ceiling(), false);
        }
        PlannedMonth before = null;
        for (PlannedMonth p : usable) {
            if (p.month().isBefore(month)) before = p;
        }
        return new Ceiling((before != null ? before : usable.get(0)).ceiling(), true);
    }

    /**
     * Quanto do teto do orçamento ainda vai ser gasto entre hoje e {@code end}.
     * Mês corrente: o que resta do teto (teto − já gasto), proporcional aos
     * dias que a janela cobre do resto do mês. Meses seguintes: teto
     * proporcional.
     */
    private static List<SpendingMonthDto> spendingForecast(
            List<PlannedMonth> plans, List<Event> transactions, Set<String> debtTx, LocalDate today, LocalDate end) {
        if (plans.stream().noneMatch(p -> p.ceiling() > 0)) return null;
        List<SpendingMonthDto> out = new ArrayList<>();
        YearMonth current = YearMonth.from(today);
        for (YearMonth cursor = current; !cursor.isAfter(YearMonth.from(end)); cursor = cursor.plusMonths(1)) {
            Ceiling plan = ceilingFor(plans, cursor);
            int total = cursor.lengthOfMonth();
            LocalDate monthStart = cursor.atDay(1);
            LocalDate monthEnd = cursor.atEndOfMonth();
            LocalDate from = today.isAfter(monthStart) ? today : monthStart;
            LocalDate to = end.isBefore(monthEnd) ? end : monthEnd;
            long covered = Math.max(0, ChronoUnit.DAYS.between(from, to) + 1);
            boolean isCurrent = cursor.equals(current);
            // No mês corrente, a proporção é sobre os dias que ainda faltam (hoje incluso).
            long base = isCurrent ? ChronoUnit.DAYS.between(today, monthEnd) + 1 : total;
            double share = base > 0 ? Math.min(1, (double) covered / base) : 0;
            double spent = isCurrent ? round(envelopeSpent(transactions, debtTx, cursor)) : 0;
            double remaining = Math.max(0, plan.amount() - spent);
            out.add(new SpendingMonthDto(
                    cursor.toString(), plan.amount(), spent, share, round(remaining * share), plan.borrowed()));
        }
        return out;
    }

    /**
     * Gasto livre do mês, em competência: o que come os envelopes. Fica de
     * fora tudo que já é compromisso ou repasse — fixos recorrentes, parcelas
     * de dívida, compras de terceiros, pagamento de fatura e acerto — e o que
     * ainda é só projeção.
     */
    private static double envelopeSpent(List<Event> transactions, Set<String> debtTx, YearMonth month) {
        Map<String, Double> byCategory = new LinkedHashMap<>();
        for (Event t : transactions) {
            if (t.date() == null || !YearMonth.from(t.date()).equals(month)) continue;
            if (t.amount() >= 0 || t.thirdParty() || !REGULAR.equals(t.type()) || t.recurringId() != null) continue;
            // Projetado (o que inclui o saldo importado da fatura) ainda não foi gasto.
            if (debtTx.contains(t.id()) || PROJECTED.equals(t.status())) continue;
            byCategory.merge(String.valueOf(t.category()), -t.amount(), Double::sum);
        }
        double sum = 0;
        for (double value : byCategory.values()) sum += value;
        return sum;
    }

    private static HorizonDto projectHorizon(
            Double balance,
            List<Event> events,
            List<Event> transactions,
            Set<String> debtTx,
            List<UpcomingGroup> upcoming,
            List<PlannedMonth> plans,
            LocalDate today,
            LocalDate overdueSince,
            int days) {
        LocalDate end = today.plusDays(days);
        // A receber: o que entra na janela e o que está atrasado sem ter sido marcado.
        List<Event> incomes = events.stream()
                .filter(e -> isOverdueIncome(e, today, overdueSince)
                        || (isPendingIncome(e, today) && !e.date().isAfter(end)))
                .sorted(Comparator.comparing(Event::date))
                .toList();
        double incomeSum = 0;
        double overdueSum = 0;
        int overdueCount = 0;
        for (Event e : incomes) {
            incomeSum += e.amount();
            if (e.date().isBefore(today)) {
                overdueSum += e.amount();
                overdueCount += 1;
            }
        }
        double incomeTotal = round(incomeSum);
        Due due = dueUntil(upcoming, end);
        List<SpendingMonthDto> months = spendingForecast(plans, transactions, debtTx, today, end);
        Double spending = null;
        if (months != null) {
            double forecast = 0;
            for (SpendingMonthDto m : months) forecast += m.forecast();
            spending = round(forecast);
        }
        Double withoutSpending = balance == null ? null : round(balance + incomeTotal - due.total());
        Double leftover = withoutSpending == null || spending == null ? null : round(withoutSpending - spending);
        return new HorizonDto(
                today,
                end,
                balance,
                incomeTotal,
                incomes.size(),
                round(overdueSum),
                overdueCount,
                due.total(),
                due.count(),
                spending,
                months == null ? List.of() : months,
                leftover,
                withoutSpending);
    }

    // ─── Números ──────────────────────────────────────────────────────────────

    private static List<DebtInstallmentDto> installments(DebtDto debt) {
        return debt.installments() == null ? List.of() : debt.installments();
    }

    private static double number(BigDecimal value) {
        return value == null ? 0 : value.doubleValue();
    }

    private static long cents(double amount) {
        return Math.round(amount * 100);
    }

    /** {@code Math.round(v * 100) / 100} do JavaScript. */
    private static double round(double value) {
        return Math.round(value * 100) / 100.0;
    }
}
