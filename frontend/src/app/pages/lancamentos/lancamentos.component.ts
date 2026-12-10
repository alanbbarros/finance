import { Component, computed, inject, signal } from '@angular/core';
import { TopbarComponent } from '../../shared/topbar/topbar.component';
import { TransactionModalComponent } from '../../shared/transaction-modal/transaction-modal.component';
import { TipDirective } from '../../shared/directives/tip.directive';
import { SalaryModalComponent } from './salario/salary-modal.component';
import { FinanceStoreService, StoredTransaction } from '../../services/finance-store.service';
import { CalendarService } from '../../services/calendar.service';
import { UiFeedbackService } from '../../services/ui-feedback.service';
import { ConfirmService } from '../../services/confirm.service';
import {
  CategoryKey,
  RecurringTransaction,
  TransactionStatus,
  fmtBRL,
  fmtBRLshort,
  weekdayName,
} from '../../data/finance.data';

interface AccountChip {
  id: string;
  label: string;
  badge: string;
  color: string;
  count: number;
  meta: string;
}

@Component({
  selector: 'app-lancamentos',
  standalone: true,
  imports: [TopbarComponent, TransactionModalComponent, TipDirective, SalaryModalComponent],
  templateUrl: './lancamentos.component.html',
  styleUrls: ['./lancamentos.component.css', './lancamentos-mobile.css'],
})
export class LancamentosComponent {
  private store = inject(FinanceStoreService);
  private feedback = inject(UiFeedbackService);
  private confirm = inject(ConfirmService);
  readonly calendar = inject(CalendarService);

  /** Modal do salário (contracheque + quinzenas). */
  readonly salaryOpen = signal(false);

  readonly monthLabel = this.calendar.monthLabel;
  readonly monthTitle = computed(() => {
    const label = this.monthLabel();
    return label ? label[0].toUpperCase() + label.slice(1) : '';
  });
  readonly fmtBRL = fmtBRL;

  readonly categoryMap = this.store.categoryMap;
  readonly categoryEntries = this.store.categoryEntries;

  readonly cards = this.store.cards;
  readonly recurring = this.store.recurring;

  readonly searchText = signal('');
  readonly filterStatus = signal<TransactionStatus | 'all'>('all');
  readonly filterType = signal<'all' | 'entrada' | 'saida'>('all');
  readonly filterCat = signal<CategoryKey | 'all'>('all');
  /** Celular: o painel de filtros abre sob demanda. */
  readonly filtersOpen = signal(false);
  readonly activeFilterCount = computed(
    () => [this.filterStatus(), this.filterType(), this.filterCat()].filter((value) => value !== 'all').length,
  );
  readonly filterAccount = signal<string>('all');
  readonly listMode = signal<'transactions' | 'recurring'>('transactions');
  readonly collapsedDates = signal<ReadonlySet<string>>(new Set<string>());

  readonly monthTransactions = computed(() => {
    const month = this.calendar.selectedMonth();
    return this.store.transactions().filter((t) => t.date?.startsWith(month));
  });

  readonly accountChips = computed<AccountChip[]>(() => {
    const txs = this.monthTransactions();
    const cashTxs = txs.filter((t) => !t.cardId);
    const chips: AccountChip[] = [
      {
        id: 'all',
        label: 'Todos',
        badge: '*',
        color: 'var(--surface-3)',
        count: txs.length,
        meta: `${this.sourceCount(txs)} fontes`,
      },
      {
        id: 'account',
        label: 'Conta',
        badge: 'CC',
        color: '#4A4F5C',
        count: cashTxs.length,
        meta: this.accountMeta(cashTxs),
      },
    ];

    for (const card of this.cards()) {
      const cardTxs = txs.filter((t) => t.cardId === card.id);
      chips.push({
        id: card.id,
        label: card.name,
        badge: this.cardBadge(card.name),
        color: card.color || '#1F2530',
        count: cardTxs.length,
        meta: this.accountMeta(cardTxs),
      });
    }

    return chips;
  });

  readonly filtered = computed(() => {
    const txs = this.monthTransactions();
    const search = this.searchText().toLowerCase().trim();
    const status = this.filterStatus();
    const type = this.filterType();
    const cat = this.filterCat();
    const account = this.filterAccount();

    return txs.filter((t) => {
      if (search && !t.label.toLowerCase().includes(search)) return false;
      if (status !== 'all' && t.status !== status) return false;
      if (type === 'entrada' && t.amount <= 0) return false;
      if (type === 'saida' && t.amount >= 0) return false;
      if (cat !== 'all' && t.category !== cat) return false;
      if (account === 'account' && t.cardId) return false;
      if (account !== 'all' && account !== 'account' && t.cardId !== account) return false;
      return true;
    });
  });

  readonly groups = computed(() => {
    const map = new Map<string, StoredTransaction[]>();
    for (const t of this.filtered()) {
      const key = t.date ?? this.calendar.dateForDay(t.day);
      const arr = map.get(key) ?? [];
      arr.push(t);
      map.set(key, arr);
    }
    return [...map.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, txs]) => {
        const income = txs.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0);
        const expense = txs.filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0);
        return {
          date,
          day: Number(date.slice(8, 10)),
          txs,
          count: txs.length,
          income,
          expense,
          net: income + expense,
        };
      });
  });

  readonly summary = computed(() => {
    const txs = this.filtered();
    const income = txs.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0);
    const expense = txs.filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0);
    return { income, expense, balance: income + expense, count: txs.length };
  });

  readonly listSummary = computed(() => {
    if (this.listMode() === 'recurring') {
      const total = this.recurring().length;
      return `${total} ${total === 1 ? 'recorrente' : 'recorrentes'}`;
    }
    const dayCount = this.groups().length;
    const txCount = this.summary().count;
    return `${dayCount} ${dayCount === 1 ? 'dia' : 'dias'} · ${txCount} ${txCount === 1 ? 'lancamento' : 'lancamentos'}`;
  });

  readonly allGroupsCollapsed = computed(() => {
    const groups = this.groups();
    const collapsed = this.collapsedDates();
    return groups.length > 0 && groups.every((g) => collapsed.has(g.date));
  });

  async removeTx(tx: StoredTransaction) {
    if (this.feedback.isPending(`transaction:remove:${tx.id}`)) return;
    const ok = await this.confirm.ask({
      title: 'Remover lançamento?',
      message: `"${tx.label}" (${fmtBRL(tx.amount, { sign: true })}) será removido do livro-caixa.`,
      confirmLabel: 'Remover',
      tone: 'danger',
    });
    if (!ok) return;
    this.store.removeTransaction(tx.id).subscribe({ error: () => {} });
  }

  markDone(id: string) {
    if (this.feedback.isPending(`transaction:done:${id}`)) return;
    this.store.markDone(id).subscribe({ error: () => {} });
  }

  async removeRecurring(rule: RecurringTransaction) {
    if (this.feedback.isPending(`recurring:remove:${rule.id}`)) return;
    const ok = await this.confirm.ask({
      title: 'Remover recorrência?',
      message: `A regra "${rule.label}" e seus lançamentos agendados futuros serão removidos.`,
      confirmLabel: 'Remover',
      tone: 'danger',
    });
    if (!ok) return;
    this.store.removeRecurring(rule.id).subscribe({ error: () => {} });
  }

  toggleRecurringActive(rule: RecurringTransaction) {
    if (this.feedback.isPending(`recurring:update:${rule.id}`)) return;
    this.store
      .updateRecurring(rule.id, {
        label: rule.label,
        amount: rule.amount,
        category: rule.category,
        dayOfMonth: rule.dayOfMonth,
        cardId: rule.cardId ?? null,
        startDate: rule.startDate,
        endDate: rule.endDate ?? null,
        currentInstallment: rule.currentInstallment ?? null,
        totalInstallments: rule.totalInstallments ?? null,
        active: !rule.active,
      })
      .subscribe({ error: () => {} });
  }

  selectAccount(id: string): void {
    this.filterAccount.set(id);
  }

  toggleDay(date: string): void {
    const next = new Set(this.collapsedDates());
    if (next.has(date)) next.delete(date);
    else next.add(date);
    this.collapsedDates.set(next);
  }

  toggleAllGroups(): void {
    if (this.allGroupsCollapsed()) {
      this.collapsedDates.set(new Set<string>());
      return;
    }
    this.collapsedDates.set(new Set(this.groups().map((g) => g.date)));
  }

  isDayCollapsed(date: string): boolean {
    return this.collapsedDates().has(date);
  }

  isTxBusy(id: string): boolean {
    return this.feedback.isPending(`transaction:remove:${id}`) || this.feedback.isPending(`transaction:done:${id}`);
  }

  isRecurringBusy(id: string): boolean {
    return this.feedback.isPending(`recurring:update:${id}`) || this.feedback.isPending(`recurring:remove:${id}`);
  }

  catLabel(cat: CategoryKey): string {
    return this.categoryMap()[cat]?.label ?? cat;
  }

  catTone(cat: CategoryKey): string {
    return this.categoryMap()[cat]?.tone ?? 'misc';
  }

  dayDateLabel(date: string): string {
    const [y, m, d] = date.split('-');
    return `${d}/${m}/${y.slice(2)}`;
  }

  weekdayLabel(day: number, date?: string): string {
    if (date) {
      const [y, m] = date.split('-');
      return weekdayName(day, `${y}-${m}`);
    }
    return weekdayName(day, this.calendar.selectedMonth());
  }

  dayLabel(day: number, date?: string): string {
    if (date) return `${this.dayDateLabel(date)} · ${this.weekdayLabel(day, date)}`;
    return `${String(day).padStart(2, '0')}/${this.calendar.selectedMonth().slice(5, 7)} · ${weekdayName(day, this.calendar.selectedMonth())}`;
  }

  private accountMeta(txs: StoredTransaction[]): string {
    const total = txs.reduce((sum, tx) => sum + tx.amount, 0);
    return `${txs.length} · ${fmtBRLshort(total)}`;
  }

  private sourceCount(txs: StoredTransaction[]): number {
    const ids = new Set(txs.map((t) => t.cardId ?? 'account'));
    return ids.size;
  }

  private cardBadge(name: string): string {
    const compact = name.trim().replace(/\s+/g, '');
    if (!compact) return 'C';
    if (compact.length <= 2) return compact.toUpperCase();
    return compact[0].toUpperCase();
  }

  defaultDateForSelectedMonth(): string {
    const selectedMonth = this.calendar.selectedMonth();
    const currentMonth = this.calendar.today().slice(0, 7);
    const day = selectedMonth === currentMonth ? new Date().getDate() : 1;
    return this.calendar.dateForDay(day);
  }
}
