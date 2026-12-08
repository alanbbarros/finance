import { CashBalanceReference, CashEvent, buildCashTimeline, monthRange } from './cash-timeline';
import { Debt, isCashTransaction } from './finance.data';

const cents = (amount: number) => Math.round(amount * 100);

/** Parcelas avulsas entram no caixa na data do vencimento, até o pagamento gerar o lançamento. */
export function pendingCashInstallments(debts: Debt[], transactions: CashEvent[]): CashEvent[] {
  const ids = new Set(transactions.map((transaction) => transaction.id));
  return debts
    .filter((debt) => !debt.payrollDeducted && !debt.settlement && !debt.cardId)
    .flatMap((debt) =>
      debt.installments
        .filter((item) => item.status === 'pending' && !(item.transactionId && ids.has(item.transactionId)))
        .map((item) => ({
          id: `debt:${item.id}`,
          date: item.dueDate,
          day: Number(item.dueDate.slice(8, 10)),
          label: `${debt.label} · ${item.sequenceNo}/${debt.totalInstallments}`,
          category: debt.category,
          amount: -item.plannedAmount,
          status: 'scheduled',
        })),
    );
}

export function budgetMonthCash(
  month: string,
  today: string,
  reference: CashBalanceReference | null,
  events: CashEvent[],
) {
  const range = monthRange(month);
  const past = range.end < today;
  const future = range.start > today;
  const cash = events.filter(isCashTransaction);
  const timeline = reference ? buildCashTimeline(cash, range, today, reference) : null;
  const opening = timeline?.openingBalance ?? null;
  const overdue = past
    ? []
    : cash.filter(
        (event) => event.amount < 0 && event.status !== 'done' && event.date < today && event.date < range.start,
      );
  const overdueTotal = overdue.reduce((sum, event) => sum - cents(event.amount), 0);
  const openingBalance = opening === null ? null : (cents(opening) - (future ? overdueTotal : 0)) / 100;

  const inMonth = cash.filter((event) => event.date >= range.start && event.date <= range.end);
  const realized = (event: CashEvent) => event.status === 'done' && event.date <= today;
  const incomes = inMonth.filter(
    (event) =>
      event.amount > 0 &&
      event.type !== 'balance_adjustment' &&
      (realized(event) || (!past && event.date >= today && !event.thirdParty)),
  );
  const payments = [
    ...inMonth.filter((event) => event.amount < 0 && event.type !== 'balance_adjustment' && (realized(event) || !past)),
    ...(future ? [] : overdue),
  ];
  const sum = (items: CashEvent[]) => items.reduce((total, event) => total + cents(event.amount), 0);
  const adjustment = sum(inMonth.filter((event) => event.type === 'balance_adjustment' && realized(event)));

  return {
    openingBalance,
    incomes: incomes.sort((a, b) => a.date.localeCompare(b.date)),
    received: sum(incomes.filter(realized)) / 100,
    expected: sum(incomes.filter((event) => !realized(event))) / 100,
    payments: payments.sort((a, b) => a.date.localeCompare(b.date)),
    paymentTotal: -sum(payments) / 100 || 0,
    adjustment: adjustment / 100,
  };
}
