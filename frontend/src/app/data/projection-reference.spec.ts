import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CashBalanceReference, CashEvent, buildCashTimeline, rollingRange } from './cash-timeline';
import { CreditCard, Debt, Transaction } from './finance.data';
import { freeUntilNextIncome, projectHorizon } from './horizon';
import { projectedInvoiceTransactions } from './projections';
import { upcomingPayments } from './timeline-lenses';

/**
 * Testes de referência da projeção da Visão ("Livre até o próximo salário" e
 * a projeção de 30/60/90 dias). As fixtures (fictícias) ficam no backend, que
 * passa a fazer o cálculo: o resultado esperado de cada uma foi gerado por
 * este cálculo do Angular, montado exatamente como o dashboard o monta.
 *
 * Para regenerar o esperado: UPDATE_PROJECTION_FIXTURES=1 npx vitest run projection-reference
 */
const DIR = new URL('../../../../backend/src/test/resources/projection/', import.meta.url);
const WINDOWS = [30, 60, 90] as const;

interface ApiTransaction extends Omit<Transaction, 'day'> {
  id: string;
  date: string;
}

interface Fixture {
  description: string;
  today: string;
  reference: CashBalanceReference | null;
  transactions: ApiTransaction[];
  cards: CreditCard[];
  debts: Debt[];
  budgetPlans: { monthKey: string; categorias: { id: string; amount: number }[] }[];
  expected?: Record<string, unknown>;
}

/** Igual ao toStored do FinanceStoreService. */
function toStored(t: ApiTransaction): CashEvent {
  return { ...t, day: Number(t.date.slice(8, 10)), type: t.type ?? 'regular' };
}

/** Igual ao DashboardComponent: events, now().balance, freeNow e projection. */
function compute(f: Fixture, days: number) {
  const transactions = f.transactions.map(toStored);
  const events: CashEvent[] = [...transactions, ...projectedInvoiceTransactions(f.cards, f.today, transactions)];
  const balance = buildCashTimeline(events, rollingRange(f.today, days), f.today, f.reference).days[0].balance;
  const plans = f.budgetPlans.map((p) => ({
    month: p.monthKey,
    ceiling: Math.round(p.categorias.reduce((sum, c) => sum + (Number(c.amount) || 0), 0) * 100) / 100,
  }));
  return {
    today: f.today,
    balance,
    freeUntilIncome: freeUntilNextIncome(
      balance,
      events,
      upcomingPayments(events, f.debts, f.today, 120, Infinity),
      f.today,
    ),
    horizon: projectHorizon({
      balance,
      events,
      transactions,
      debts: f.debts,
      upcoming: upcomingPayments(events, f.debts, f.today, days, Infinity),
      plans,
      today: f.today,
      days,
    }),
  };
}

const files = readdirSync(DIR).filter((name) => name.endsWith('.json'));

describe('projeção da Visão — referência', () => {
  it('tem fixtures', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  for (const name of files) {
    const url = new URL(name, DIR);
    const fixture = JSON.parse(readFileSync(url, 'utf8')) as Fixture;

    if (process.env['UPDATE_PROJECTION_FIXTURES']) {
      const expected = Object.fromEntries(WINDOWS.map((days) => [String(days), compute(fixture, days)]));
      writeFileSync(url, JSON.stringify({ ...fixture, expected }, null, 2) + '\n');
    }

    for (const days of WINDOWS) {
      it(`${name} — ${days} dias`, () => {
        const expected = JSON.parse(readFileSync(url, 'utf8')).expected?.[String(days)];
        // JSON.stringify/parse: compara como o backend vai devolver (sem undefined).
        expect(JSON.parse(JSON.stringify(compute(fixture, days)))).toEqual(expected);
      });
    }
  }
});
