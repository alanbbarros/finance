import { Injectable, computed, inject, signal } from '@angular/core';
import { forkJoin, Observable, of, OperatorFunction } from 'rxjs';
import { catchError, finalize, map, switchMap, tap } from 'rxjs/operators';
import {
  Transaction,
  CreditCard,
  Debt,
  Category,
  CategoryKey,
  ToneKey,
  TransactionStatus,
  RecurringTransaction,
} from '../data/finance.data';
import { AddPurchasePayload, CardsApiService, CardPayload } from './api/cards-api.service';
import { TransactionsApiService, ApiTransaction } from './api/transactions-api.service';
import { DebtsApiService, DebtPayload } from './api/debts-api.service';
import { CategoriesApiService, ApiCategory, CategoryPayload } from './api/categories-api.service';
import { RecurringApiService, ApiRecurringTransaction, RecurringPayload } from './api/recurring-api.service';
import { UiFeedbackService } from './ui-feedback.service';

export interface StoredTransaction extends Transaction {
  id: string;
  date: string;
  editable: boolean;
}

export interface StoredCategory extends Category {
  id: string;
  slug: string;
  archived: boolean;
  sortOrder: number;
}

function toStored(t: ApiTransaction): StoredTransaction {
  return {
    id: t.id,
    date: t.date,
    day: Number(t.date.slice(8, 10)),
    amount: t.amount,
    invoiceInstallments: t.invoiceInstallments,
    category: t.category as CategoryKey,
    label: t.label,
    status: t.status as TransactionStatus,
    type: (t.type ?? 'regular') as StoredTransaction['type'],
    debtPayment: t.debtPayment,
    thirdParty: t.thirdParty,
    settled: t.settled,
    editable: t.editable,
    cardId: t.cardId,
    cardName: t.cardName,
    cardColor: t.cardColor,
    recurringId: t.recurringId,
  };
}

function toStoredCategory(c: ApiCategory): StoredCategory {
  return {
    id: c.id,
    slug: c.slug,
    label: c.label,
    kind: c.kind,
    tone: c.tone as ToneKey,
    archived: c.archived,
    sortOrder: c.sortOrder,
  };
}

function toStoredRecurring(r: ApiRecurringTransaction): RecurringTransaction {
  return {
    id: r.id,
    label: r.label,
    amount: r.amount,
    category: r.category as CategoryKey,
    dayOfMonth: r.dayOfMonth,
    cardId: r.cardId,
    cardName: r.cardName,
    startDate: r.startDate,
    endDate: r.endDate,
    currentInstallment: r.currentInstallment,
    totalInstallments: r.totalInstallments,
    active: r.active,
  };
}

@Injectable({ providedIn: 'root' })
export class FinanceStoreService {
  private readonly cardsApi = inject(CardsApiService);
  private readonly txApi = inject(TransactionsApiService);
  private readonly debtsApi = inject(DebtsApiService);
  private readonly categoriesApi = inject(CategoriesApiService);
  private readonly recurringApi = inject(RecurringApiService);
  private readonly feedback = inject(UiFeedbackService);

  private readonly _transactions = signal<StoredTransaction[]>([]);
  private readonly _cards = signal<CreditCard[]>([]);
  private readonly _debts = signal<Debt[]>([]);
  private readonly _categories = signal<StoredCategory[]>([]);
  private readonly _recurring = signal<RecurringTransaction[]>([]);

  readonly loading = signal(false);
  readonly loadFailed = signal(false);
  readonly transactions = this._transactions.asReadonly();
  readonly cards = this._cards.asReadonly();
  readonly debts = this._debts.asReadonly();
  readonly categories = this._categories.asReadonly();
  readonly recurring = this._recurring.asReadonly();

  /** Active (non-archived) categories indexed by slug. */
  readonly categoryMap = computed(() => this.indexCategories(this._categories().filter((c) => !c.archived)));

  /** Every category, archived ones included: old transactions still show their name and color. */
  readonly allCategoryMap = computed(() => this.indexCategories(this._categories()));

  readonly categoryEntries = computed(() => {
    const map = this.categoryMap();
    return Object.keys(map)
      .map((slug) => ({ slug, ...map[slug] }))
      .sort((a, b) => a.label.localeCompare(b.label));
  });

  constructor() {
    this.loadAll();
  }

  /** Tenta de novo depois de uma carga que falhou. */
  reload(): void {
    if (!this.loading()) this.loadAll();
  }

  private indexCategories(categories: StoredCategory[]): Record<string, Category> {
    const out: Record<string, Category> = {};
    for (const c of categories) out[c.slug] = { label: c.label, kind: c.kind, tone: c.tone };
    return out;
  }

  private loadAll(): void {
    this.loading.set(true);
    this.loadFailed.set(false);
    const request = forkJoin({
      cards: this.cardsApi.list(),
      transactions: this.txApi.list(),
      debts: this.debtsApi.list(),
      categories: this.categoriesApi.list(),
      recurring: this.recurringApi.list(),
    }).pipe(
      tap(({ cards, transactions, debts, categories, recurring }) => {
        this._cards.set(cards);
        this._transactions.set(transactions.map(toStored));
        this._debts.set(debts);
        this._categories.set(categories.map(toStoredCategory).sort((a, b) => a.sortOrder - b.sortOrder));
        this._recurring.set(recurring.map(toStoredRecurring));
      }),
      finalize(() => this.loading.set(false)),
    );

    this.feedback
      .track('app:init', request, {
        error: 'Não foi possível carregar os dados.',
      })
      .subscribe({ error: () => this.loadFailed.set(true) });
  }

  /** Recarrega recorrências + lançamentos (após alterações feitas fora do store, ex.: salário). */
  refreshRecurringAndTransactions(): Observable<void> {
    return forkJoin({
      recurring: this.recurringApi.list(),
      refreshed: this.refreshTransactionsAndCards(),
    }).pipe(
      tap(({ recurring }) => this._recurring.set(recurring.map(toStoredRecurring))),
      map(() => undefined),
      catchError(() => this.savedButStale()),
    );
  }

  /**
   * Recarga depois de gravar. Se só ela falhar, a ação já valeu: dizer que não
   * foi possível faria a pessoa repetir, e pagar a mesma parcela duas vezes.
   */
  private thenRefresh<T>(refresh: () => Observable<void>): OperatorFunction<T, void> {
    return switchMap(() => refresh().pipe(catchError(() => this.savedButStale())));
  }

  private savedButStale(): Observable<void> {
    this.feedback.warning('Foi salvo, mas a tela não atualizou.', 'Recarregue a página antes de repetir a ação.');
    return of(undefined);
  }

  private refreshTransactionsAndCards(): Observable<void> {
    return forkJoin({
      transactions: this.txApi.list(),
      cards: this.cardsApi.list(),
    }).pipe(
      tap(({ transactions, cards }) => {
        this._transactions.set(transactions.map(toStored));
        this._cards.set(cards);
      }),
      map(() => undefined),
    );
  }

  private refreshDebtsTransactionsCards(): Observable<void> {
    return forkJoin({
      debts: this.debtsApi.list(),
      transactions: this.txApi.list(),
      cards: this.cardsApi.list(),
    }).pipe(
      tap(({ debts, transactions, cards }) => {
        this._debts.set(debts);
        this._transactions.set(transactions.map(toStored));
        this._cards.set(cards);
      }),
      map(() => undefined),
    );
  }

  // ─── Transaction actions ───────────────────────────────────────────────────

  addTransaction(tx: Omit<StoredTransaction, 'id' | 'editable'>): Observable<void> {
    const request = this.txApi
      .create({
        date: tx.date,
        amount: tx.amount,
        category: tx.category,
        label: tx.label,
        status: tx.status,
        cardId: tx.cardId ?? null,
        thirdParty: tx.thirdParty ?? false,
      })
      .pipe(this.thenRefresh(() => this.refreshTransactionsAndCards()));

    return this.feedback.track('transaction:create', request, {
      success: 'Lançamento salvo.',
      error: 'Não foi possível salvar o lançamento.',
    });
  }

  updateTransaction(updated: Omit<StoredTransaction, 'editable'>): Observable<void> {
    const request = this.txApi
      .update(updated.id, {
        date: updated.date,
        amount: updated.amount,
        category: updated.category,
        label: updated.label,
        status: updated.status,
        cardId: updated.cardId ?? null,
        thirdParty: updated.thirdParty ?? false,
      })
      .pipe(this.thenRefresh(() => this.refreshTransactionsAndCards()));

    return this.feedback.track(`transaction:update:${updated.id}`, request, {
      success: 'Lançamento atualizado.',
      error: 'Não foi possível atualizar o lançamento.',
    });
  }

  removeTransaction(id: string): Observable<void> {
    const request = this.txApi.remove(id).pipe(this.thenRefresh(() => this.refreshTransactionsAndCards()));
    return this.feedback.track(`transaction:remove:${id}`, request, {
      success: 'Lançamento removido.',
      error: 'Não foi possível remover o lançamento.',
    });
  }

  /** `amount` (com sinal) é o valor real, quando foi diferente do previsto. */
  markDone(id: string, amount?: number): Observable<void> {
    const request = this.txApi.markDone(id, amount).pipe(this.thenRefresh(() => this.refreshTransactionsAndCards()));
    return this.feedback.track(`transaction:done:${id}`, request, {
      success: 'Lançamento marcado como realizado.',
      error: 'Não foi possível marcar o lançamento.',
    });
  }

  // ─── Card actions ──────────────────────────────────────────────────────────

  addCard(payload: CardPayload) {
    const request = this.cardsApi.create(payload).pipe(
      tap((saved) => {
        this._cards.update((list) => [...list, saved]);
      }),
    );
    return this.feedback.track('card:create', request, {
      success: 'Cartão salvo.',
      error: 'Não foi possível salvar o cartão.',
    });
  }

  updateCard(id: string, payload: CardPayload) {
    const request = this.cardsApi.update(id, payload).pipe(
      tap((saved) => {
        this._cards.update((list) => list.map((c) => (c.id === id ? saved : c)));
        this._transactions.update((list) =>
          list.map((t) => (t.cardId === id ? { ...t, cardName: saved.name, cardColor: saved.color } : t)),
        );
      }),
    );
    return this.feedback.track(`card:update:${id}`, request, {
      success: 'Cartão atualizado.',
      error: 'Não foi possível atualizar o cartão.',
    });
  }

  removeCard(id: string): Observable<void> {
    const request = this.cardsApi.remove(id).pipe(
      tap(() => {
        this._cards.update((list) => list.filter((c) => c.id !== id));
      }),
    );
    return this.feedback.track(`card:delete:${id}`, request, {
      success: 'Cartão excluído.',
      error: 'Não foi possível excluir o cartão.',
    });
  }

  markCardPaid(cardId: string, closeDate: string): Observable<CreditCard> {
    const request = this.cardsApi.markPaid(cardId, closeDate).pipe(
      tap((saved) => this._cards.update((list) => list.map((c) => (c.id === cardId ? saved : c)))),
      switchMap((saved) =>
        this.txApi.list().pipe(
          map((transactions) => this._transactions.set(transactions.map(toStored))),
          catchError(() => this.savedButStale()),
          map(() => saved),
        ),
      ),
    );
    return this.feedback.track(`card:paid:${cardId}`, request, {
      success: 'Fatura marcada como paga.',
      error: 'Não foi possível marcar a fatura como paga.',
    });
  }

  addCardPurchase(cardId: string, purchase: AddPurchasePayload): Observable<CreditCard> {
    const request = this.cardsApi.addPurchase(cardId, purchase).pipe(
      tap((saved) => {
        this._cards.update((list) => list.map((c) => (c.id === cardId ? saved : c)));
      }),
    );
    return this.feedback.track(`card:purchase:${cardId}`, request, {
      success: 'Compra adicionada.',
      error: 'Não foi possível adicionar a compra.',
    });
  }

  // ─── Category actions ──────────────────────────────────────────────────────

  addCategory(payload: CategoryPayload): Observable<ApiCategory> {
    const request = this.categoriesApi.create(payload).pipe(
      tap((saved) => {
        this._categories.update((list) => [...list, toStoredCategory(saved)].sort((a, b) => a.sortOrder - b.sortOrder));
      }),
    );
    return this.feedback.track('category:create', request, {
      success: 'Categoria criada.',
      error: 'Não foi possível criar a categoria.',
    });
  }

  updateCategory(id: string, payload: CategoryPayload): Observable<ApiCategory> {
    const request = this.categoriesApi.update(id, payload).pipe(
      tap((saved) => {
        this._categories.update((list) =>
          list.map((c) => (c.id === id ? toStoredCategory(saved) : c)).sort((a, b) => a.sortOrder - b.sortOrder),
        );
      }),
    );
    return this.feedback.track(`category:update:${id}`, request, {
      success: 'Categoria atualizada.',
      error: 'Não foi possível atualizar a categoria.',
    });
  }

  archiveCategory(id: string): Observable<ApiCategory> {
    const request = this.categoriesApi.archive(id).pipe(
      tap((saved) => {
        this._categories.update((list) => list.map((c) => (c.id === id ? toStoredCategory(saved) : c)));
      }),
    );
    return this.feedback.track(`category:archive:${id}`, request, {
      success: 'Categoria arquivada.',
      error: 'Não foi possível arquivar a categoria.',
    });
  }

  /** Recarrega dividas, lançamentos e cartoes (usado apos confirmar/desfazer acerto). */
  refreshAfterSettlement(): Observable<void> {
    return this.refreshDebtsTransactionsCards().pipe(catchError(() => this.savedButStale()));
  }

  // ─── Debt actions ──────────────────────────────────────────────────────────

  payDebtNext(debtId: string): Observable<void> {
    const request = this.debtsApi.payNext(debtId).pipe(this.thenRefresh(() => this.refreshDebtsTransactionsCards()));
    return this.feedback.track(`debt:pay:${debtId}`, request, {
      success: 'Parcela registrada como paga.',
      error: 'Não foi possível pagar a parcela.',
    });
  }

  payDebtInstallment(debtId: string): Observable<void> {
    return this.payDebtNext(debtId);
  }

  advanceDebtInstallments(
    debtId: string,
    installmentIds: string[],
    paidAmount: number,
    date: string,
  ): Observable<void> {
    const request = this.debtsApi
      .advance(debtId, { installmentIds, paidAmount, date })
      .pipe(this.thenRefresh(() => this.refreshDebtsTransactionsCards()));
    return this.feedback.track(`debt:advance:${debtId}`, request, {
      success: 'Parcelas adiantadas.',
      error: 'Não foi possível adiantar as parcelas.',
    });
  }

  addDebt(debt: DebtPayload): Observable<Debt> {
    const request = this.debtsApi.create(debt).pipe(
      tap((saved) => {
        this._debts.update((list) => [...list, saved]);
      }),
    );
    return this.feedback.track('debt:create', request, {
      success: 'Dívida criada.',
      error: 'Não foi possível criar a dívida.',
    });
  }

  removeDebt(debtId: string): Observable<void> {
    const request = this.debtsApi.remove(debtId).pipe(this.thenRefresh(() => this.refreshDebtsTransactionsCards()));
    return this.feedback.track(`debt:remove:${debtId}`, request, {
      success: 'Dívida excluída.',
      error: 'Não foi possível excluir a dívida.',
    });
  }

  addRecurring(payload: RecurringPayload): Observable<void> {
    const request = this.recurringApi.create(payload).pipe(
      tap((saved) => {
        this._recurring.update((list) => [...list, toStoredRecurring(saved)]);
      }),
      this.thenRefresh(() => this.refreshTransactionsAndCards()),
    );
    return this.feedback.track('recurring:create', request, {
      success: 'Recorrência criada.',
      error: 'Não foi possível criar a recorrência.',
    });
  }

  updateRecurring(id: string, payload: RecurringPayload): Observable<void> {
    const request = this.recurringApi.update(id, payload).pipe(
      tap((saved) => {
        this._recurring.update((list) => list.map((r) => (r.id === id ? toStoredRecurring(saved) : r)));
      }),
      this.thenRefresh(() => this.refreshTransactionsAndCards()),
    );
    return this.feedback.track(`recurring:update:${id}`, request, {
      success: 'Recorrência atualizada.',
      error: 'Não foi possível atualizar a recorrência.',
    });
  }

  removeRecurring(id: string): Observable<void> {
    const request = this.recurringApi.remove(id).pipe(
      tap(() => {
        this._recurring.update((list) => list.filter((r) => r.id !== id));
      }),
      this.thenRefresh(() => this.refreshTransactionsAndCards()),
    );
    return this.feedback.track(`recurring:remove:${id}`, request, {
      success: 'Recorrência removida.',
      error: 'Não foi possível remover a recorrência.',
    });
  }
}
