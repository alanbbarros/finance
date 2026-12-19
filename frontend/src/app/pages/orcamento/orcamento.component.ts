import { Component, computed, effect, inject, signal, untracked, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { finalize } from 'rxjs/operators';
import { budgetMonthCash, pendingCashInstallments } from '../../data/budget-cash';
import {
  EnvelopePriority,
  PRIORITY_META,
  PRIORITY_ORDER,
  budgetCategoryActivity,
  categoryLimitBalance,
} from '../../data/budget-plan';
import { CashBalanceReference, CashEvent } from '../../data/cash-timeline';
import { fmtBRL } from '../../data/finance.data';
import { BudgetState, Categoria, budgetCategoriesFromCatalog } from '../../data/orcamento.data';
import { projectedInvoiceTransactions } from '../../data/projections';
import { BudgetPlan, BudgetPlansApiService } from '../../services/api/budget-plans-api.service';
import { CashBalanceApiService } from '../../services/api/cash-balance-api.service';
import { CalendarService } from '../../services/calendar.service';
import { ConfirmService } from '../../services/confirm.service';
import { FinanceStoreService } from '../../services/finance-store.service';
import { UiFeedbackService } from '../../services/ui-feedback.service';
import { CategoryManagerComponent } from '../../shared/category-manager/category-manager.component';
import { TopbarComponent } from '../../shared/topbar/topbar.component';

const MONTH_SHORT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const round = (value: number) => Math.round(value * 100) / 100;
const sum = (values: number[]) => round(values.reduce((total, value) => total + value, 0));
const planIncome = (plan: BudgetPlan | null) => sum(plan?.receitas.map((income) => income.amount) ?? []);

@Component({
  selector: 'app-orcamento',
  standalone: true,
  imports: [TopbarComponent, FormsModule, RouterLink, CategoryManagerComponent],
  templateUrl: './orcamento.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./orcamento.component.css', './orcamento-tracking.css'],
})
export class OrcamentoComponent {
  private readonly budgetApi = inject(BudgetPlansApiService);
  private readonly store = inject(FinanceStoreService);
  private readonly feedback = inject(UiFeedbackService);
  private readonly confirm = inject(ConfirmService);
  private readonly calendar = inject(CalendarService);
  private readonly referenceApi = inject(CashBalanceApiService);

  readonly fmtBRL = fmtBRL;
  readonly monthKey = this.calendar.selectedMonth;
  readonly monthLabel = this.calendar.monthLabel;
  readonly today = this.calendar.today();
  readonly currentMonth = this.today.slice(0, 7);
  readonly past = computed(() => this.monthKey() < this.currentMonth);
  readonly future = computed(() => this.monthKey() > this.currentMonth);
  readonly year = computed(() => Number(this.monthKey().slice(0, 4)));
  private readonly plans = signal<BudgetPlan[]>([]);
  readonly yearMonths = computed(() =>
    MONTH_SHORT.map((short, index) => {
      const key = `${this.year()}-${String(index + 1).padStart(2, '0')}`;
      return { key, short, hasPlan: this.plans().some((plan) => plan.monthKey === key) };
    }),
  );

  private readonly reference = signal<CashBalanceReference | null>(null);
  readonly referenceLoading = signal(true);
  readonly referenceFailed = signal(false);
  readonly dataLoading = this.store.loading;
  readonly dataFailed = this.store.loadFailed;
  readonly savedPlan = signal<BudgetPlan | null>(null);
  private readonly loadedMonth = signal<string | null>(null);
  readonly loadingPlan = signal(true);
  readonly planReady = computed(() => this.loadedMonth() === this.monthKey());
  readonly editable = computed(() => this.planReady() && !this.saving() && !this.dataLoading() && !this.dataFailed());
  readonly saving = signal(false);
  readonly categoriesOpen = signal(false);

  private readonly limits = signal<Categoria[]>([]);
  readonly manualIncome = signal(0);
  private readonly catalog = computed(() => budgetCategoriesFromCatalog(this.store.categories()));
  readonly envelopes = computed(() => this.mergeCatalog(this.limits()));

  readonly dirty = computed(() => {
    const saved = this.savedPlan();
    const serialize = (categories: Categoria[]) =>
      JSON.stringify(categories.map(({ id, amount, priority }) => [id, amount, priority]));
    return (
      this.manualIncome() !== planIncome(saved) ||
      serialize(this.envelopes()) !== serialize(this.mergeCatalog(saved?.categorias ?? []))
    );
  });
  readonly canSave = computed(() => this.editable() && this.dirty());

  readonly events = computed<CashEvent[]>(() => {
    const transactions = this.store.transactions();
    return [
      ...transactions,
      ...projectedInvoiceTransactions(this.store.cards(), this.today, transactions),
      ...pendingCashInstallments(this.store.debts(), transactions),
    ];
  });
  readonly carriedReserve = computed(() => {
    if (!this.future()) return 0;
    const prior = this.plans().filter((plan) => plan.monthKey >= this.currentMonth && plan.monthKey < this.monthKey());
    return sum(
      prior.flatMap((plan) => {
        const activity = budgetCategoryActivity(
          this.store.transactions(),
          this.store.debts(),
          plan.monthKey,
          this.today,
        );
        return plan.categorias.map(({ id, amount }) => {
          const { spent, pending } = activity.get(id) ?? { spent: 0, pending: 0 };
          return Math.max(0, categoryLimitBalance(amount, spent, pending));
        });
      }),
    );
  });
  readonly cash = computed(() => {
    const reference = this.dataFailed() || this.dataLoading() ? null : this.reference();
    const cash = budgetMonthCash(this.monthKey(), this.today, reference, this.events());
    const openingBalance = cash.openingBalance === null ? null : round(cash.openingBalance - this.carriedReserve());
    return { ...cash, openingBalance };
  });
  readonly usingManualIncome = computed(() => !this.past() && this.cash().received + this.cash().expected === 0);

  readonly activity = computed(() =>
    budgetCategoryActivity(this.store.transactions(), this.store.debts(), this.monthKey(), this.today),
  );

  readonly priorities = PRIORITY_ORDER;
  readonly priorityMeta = PRIORITY_META;
  readonly rows = computed(() =>
    this.envelopes().map((envelope) => {
      const { spent, pending } = this.activity().get(envelope.id) ?? { spent: 0, pending: 0 };
      const used = round(spent + pending);
      const remaining = categoryLimitBalance(envelope.amount, spent, pending);
      return {
        ...envelope,
        spent,
        pending,
        used,
        remaining,
        percent: envelope.amount > 0 ? Math.min(100, (used / envelope.amount) * 100) : 0,
      };
    }),
  );
  readonly totalLimits = computed(() => sum(this.rows().map((row) => row.amount)));
  readonly remainingLimits = computed(() => sum(this.rows().map((row) => Math.max(0, row.remaining))));
  readonly spending = computed(() => ({
    spent: sum([...this.activity().values()].map((item) => item.spent)),
    pending: sum([...this.activity().values()].map((item) => item.pending)),
  }));
  readonly outside = computed(() => {
    const active = new Set(this.rows().map((row) => row.id));
    const names = new Map(this.store.categories().map((category) => [category.slug, category.label]));
    return [...this.activity()]
      .filter(([slug]) => !active.has(slug))
      .map(([slug, item]) => ({ slug, label: names.get(slug) ?? slug, ...item }));
  });

  readonly forecast = computed(() => {
    const cash = this.cash();
    const manual = this.usingManualIncome() ? this.manualIncome() : 0;
    const reserve = this.past() ? 0 : this.remainingLimits();
    const delta = round(cash.received + cash.expected + manual - cash.paymentTotal + cash.adjustment - reserve);
    return { manual, reserve, delta, end: cash.openingBalance === null ? null : round(cash.openingBalance + delta) };
  });

  readonly prevPlan = computed(() => {
    const [year, month] = this.monthKey().split('-').map(Number);
    const prevKey = month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, '0')}`;
    return this.plans().find(
      (plan) => plan.monthKey === prevKey && plan.categorias.some((category) => category.amount > 0),
    );
  });

  constructor() {
    this.referenceApi
      .get()
      .pipe(finalize(() => this.referenceLoading.set(false)))
      .subscribe({
        next: (reference) => this.reference.set(reference),
        error: () => this.referenceFailed.set(true),
      });
    this.feedback
      .track('budget:list', this.budgetApi.list(), {
        error: 'Não foi possível carregar os planos de orçamento.',
      })
      .subscribe({
        next: (plans) =>
          this.plans.update((current) => [
            ...plans.filter((plan) => !current.some((item) => item.monthKey === plan.monthKey)),
            ...current,
          ]),
        error: () => {},
      });
    effect((onCleanup) => {
      const month = this.monthKey();
      const request = untracked(() => this.fetchPlan(month));
      onCleanup(() => request.unsubscribe());
    });
  }

  private fetchPlan(month: string) {
    this.loadedMonth.set(null);
    this.savedPlan.set(null);
    this.discard();
    this.loadingPlan.set(true);
    return this.budgetApi
      .get(month)
      .pipe(finalize(() => this.loadingPlan.set(false)))
      .subscribe({
        next: (plan) => {
          this.savedPlan.set(plan);
          this.discard();
          this.loadedMonth.set(month);
        },
        error: (error) => {
          if (error.status === 404) this.loadedMonth.set(month);
          else this.feedback.error('Não foi possível carregar o plano do mês.', this.feedback.errorMessage(error));
        },
      });
  }

  private mergeCatalog(limits: Categoria[]): Categoria[] {
    const bySlug = new Map(this.catalog().map((category) => [category.id, category]));
    for (const category of limits) {
      const catalog = bySlug.get(category.id);
      if (catalog)
        bySlug.set(category.id, {
          ...catalog,
          amount: category.amount,
          priority: category.priority ?? catalog.priority,
        });
      else if (category.amount > 0) bySlug.set(category.id, { ...category, priority: category.priority ?? 'flexivel' });
    }
    return [...bySlug.values()];
  }

  save(): void {
    if (!this.canSave()) return;
    const month = this.monthKey();
    const saved = this.savedPlan();
    const manual = this.manualIncome();
    const body: BudgetState = {
      receitas:
        manual === planIncome(saved)
          ? (saved?.receitas ?? [])
          : manual > 0
            ? [{ id: 1, label: 'Entrada prevista', amount: manual, day: 1, recurrent: false }]
            : [],
      fixos: saved?.fixos ?? [],
      metas: saved?.metas ?? [],
      categorias: this.envelopes(),
    };
    this.saving.set(true);
    this.feedback
      .track('budget:save', this.budgetApi.save(month, body), {
        success: 'Orçamento salvo.',
        error: 'Não foi possível salvar o orçamento.',
      })
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: (plan) => {
          this.plans.update((list) => [...list.filter((item) => item.monthKey !== month), plan]);
          if (this.loadedMonth() === month && this.monthKey() === month) {
            this.savedPlan.set(plan);
            this.discard();
          }
        },
        error: () => {},
      });
  }

  discard(): void {
    const saved = this.savedPlan();
    this.limits.set(saved?.categorias ?? []);
    this.manualIncome.set(planIncome(saved));
  }

  async selectMonth(month: string): Promise<void> {
    if (month === this.monthKey() || this.saving()) return;
    if (
      this.dirty() &&
      !(await this.confirm.ask({
        title: 'Trocar de mês?',
        message: 'As alterações deste orçamento serão descartadas.',
        confirmLabel: 'Trocar de mês',
      }))
    )
      return;
    this.calendar.selectedMonth.set(month);
  }

  shiftMonth(delta: number): void {
    const index = Number(this.monthKey().slice(5)) - 1;
    const month = new Date(Date.UTC(this.year(), index + delta, 1)).toISOString().slice(0, 7);
    void this.selectMonth(month);
  }

  copyFromPrev(): void {
    const prev = this.prevPlan();
    if (this.editable() && prev && this.totalLimits() === 0) {
      const active = new Set(this.catalog().map((category) => category.id));
      const source = new Map(prev.categorias.map((category) => [category.id, category]));
      this.limits.set(
        this.envelopes().map((category) => {
          const prior = source.get(category.id);
          return active.has(category.id) && prior
            ? { ...category, amount: prior.amount, priority: prior.priority }
            : category;
        }),
      );
    }
  }

  setAmount(category: Categoria, value: number | null): void {
    this.updateLimit({ ...category, amount: this.money(value) });
  }

  setPriority(category: Categoria, priority: EnvelopePriority): void {
    this.updateLimit({ ...category, priority });
  }

  setManualIncome(value: number | null): void {
    if (this.editable()) this.manualIncome.set(this.money(value));
  }

  private updateLimit(category: Categoria): void {
    if (!this.editable()) return;
    this.limits.update((limits) => [...limits.filter((item) => item.id !== category.id), category]);
  }

  private money(value: number | null): number {
    return value === null || !Number.isFinite(value) ? 0 : round(Math.max(0, Math.min(999_999_999.99, value)));
  }

  dateLabel(date: string): string {
    return `${date.slice(8, 10)}/${date.slice(5, 7)}`;
  }
}
