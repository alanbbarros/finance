import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CategoryKey, RecurringTransaction, TransactionStatus } from '../../data/finance.data';
import { CalendarService } from '../../services/calendar.service';
import { FinanceStoreService, StoredTransaction } from '../../services/finance-store.service';
import { UiFeedbackService } from '../../services/ui-feedback.service';
import { CategoryManagerComponent } from '../category-manager/category-manager.component';
import { CurrencyInputDirective } from '../directives/currency-input.directive';
import { HelpTipComponent } from '../help-tip/help-tip.component';

@Component({
  selector: 'app-transaction-modal',
  standalone: true,
  imports: [FormsModule, CategoryManagerComponent, CurrencyInputDirective, HelpTipComponent],
  templateUrl: './transaction-modal.component.html',
  styleUrl: './transaction-modal.component.css',
})
export class TransactionModalComponent {
  private readonly store = inject(FinanceStoreService);
  private readonly feedback = inject(UiFeedbackService);
  private readonly calendar = inject(CalendarService);

  readonly cards = this.store.cards;
  readonly categoryEntries = this.store.categoryEntries;

  readonly drawerOpen = signal(false);
  readonly categoriesDrawerOpen = signal(false);
  readonly editingId = signal<string | null>(null);
  readonly formError = signal<string | null>(null);
  form = this.blankForm();
  /** O usuário escolheu o status (ou está editando): mudar a data não troca mais. */
  private statusChosen = false;

  private blankForm() {
    return {
      date: this.calendar.today(),
      label: '',
      amount: 0,
      type: 'saida' as 'entrada' | 'saida',
      category: 'alimentacao' as CategoryKey,
      paymentMode: 'account' as 'account' | 'credit',
      cardId: null as string | null,
      status: 'done' as TransactionStatus,
      thirdParty: false,
      recurring: false,
      dayOfMonth: new Date().getDate(),
      endDate: '' as string | null,
      installmented: false,
      currentInstallment: 1,
      totalInstallments: 12,
      active: true,
    };
  }

  openAdd(date: string) {
    const firstCat = (this.categoryEntries()[0]?.slug ?? 'alimentacao') as CategoryKey;
    this.form = {
      ...this.blankForm(),
      date,
      dayOfMonth: Number(date.slice(8, 10)),
      category: firstCat,
      status: this.statusFor(date),
    };
    this.statusChosen = false;
    this.editingId.set(null);
    this.formError.set(null);
    this.drawerOpen.set(true);
  }

  openEdit(tx: StoredTransaction) {
    this.form = {
      ...this.blankForm(),
      date: tx.date,
      label: tx.label,
      amount: Math.abs(tx.amount),
      type: tx.amount >= 0 ? 'entrada' : 'saida',
      category: tx.category,
      paymentMode: tx.cardId ? 'credit' : 'account',
      cardId: tx.cardId ?? null,
      status: tx.status,
      thirdParty: !!tx.thirdParty,
      dayOfMonth: tx.day,
    };
    this.statusChosen = true;
    this.editingId.set(tx.id);
    this.formError.set(null);
    this.drawerOpen.set(true);
  }

  openEditRecurring(rule: RecurringTransaction) {
    this.form = {
      ...this.blankForm(),
      date: rule.startDate,
      label: rule.label,
      amount: Math.abs(rule.amount),
      type: rule.amount >= 0 ? 'entrada' : 'saida',
      category: rule.category,
      paymentMode: rule.cardId ? 'credit' : 'account',
      cardId: rule.cardId ?? null,
      status: 'scheduled',
      recurring: true,
      dayOfMonth: rule.dayOfMonth,
      endDate: rule.endDate ?? '',
      installmented: !!rule.totalInstallments,
      currentInstallment: rule.currentInstallment ?? 1,
      totalInstallments: rule.totalInstallments ?? 12,
      active: rule.active,
    };
    this.statusChosen = true;
    this.editingId.set(rule.id);
    this.formError.set(null);
    this.drawerOpen.set(true);
  }

  changeDate(date: string) {
    this.form.date = date;
    if (date && !this.statusChosen) this.form.status = this.statusFor(date);
  }

  chooseStatus(status: TransactionStatus) {
    this.form.status = status;
    this.statusChosen = true;
  }

  /** Data futura ainda não aconteceu: "realizado" sumiria dos previstos sem entrar no saldo. */
  private statusFor(date: string): TransactionStatus {
    return date > this.calendar.today() ? 'scheduled' : 'done';
  }

  openCategories() {
    this.categoriesDrawerOpen.set(true);
  }
  closeCategories() {
    this.categoriesDrawerOpen.set(false);
  }

  saveDrawer() {
    if (this.isDrawerSaving()) return;
    this.formError.set(null);

    if (!this.form.label.trim() || this.form.amount <= 0) {
      const message = 'Informe uma descricao e um valor maior que zero.';
      this.formError.set(message);
      this.feedback.warning('Revise o lancamento.', message);
      return;
    }

    const cardId = this.form.paymentMode === 'credit' ? this.form.cardId : null;
    if (this.form.paymentMode === 'credit' && !cardId) {
      const message = 'Selecione o cartão de crédito.';
      this.formError.set(message);
      this.feedback.warning('Revise o lançamento.', message);
      return;
    }

    const amount = this.form.type === 'entrada' ? this.form.amount : -this.form.amount;
    const date = this.form.date || this.calendar.today();
    const id = this.editingId();

    if (this.form.recurring) {
      if (
        this.form.installmented &&
        (this.form.currentInstallment < 1 || this.form.currentInstallment > this.form.totalInstallments)
      ) {
        const message = 'A parcela atual deve ficar entre 1 e o total de parcelas.';
        this.formError.set(message);
        this.feedback.warning('Revise o lancamento.', message);
        return;
      }
      const payload = {
        label: this.form.label.trim(),
        amount,
        category: this.form.category,
        dayOfMonth: this.form.dayOfMonth,
        cardId,
        startDate: date,
        endDate: this.form.endDate || null,
        currentInstallment: this.form.installmented ? this.form.currentInstallment : null,
        totalInstallments: this.form.installmented ? this.form.totalInstallments : null,
        active: this.form.active,
      };
      const request = id ? this.store.updateRecurring(id, payload) : this.store.addRecurring(payload);
      request.subscribe({
        next: () => this.drawerOpen.set(false),
        error: (err) => this.formError.set(this.feedback.errorMessage(err)),
      });
      return;
    }

    const payload = {
      date,
      day: Number(date.slice(8, 10)),
      label: this.form.label.trim(),
      amount,
      category: this.form.category,
      cardId,
      status: this.form.status,
      thirdParty: this.form.thirdParty,
    };
    const request = id ? this.store.updateTransaction({ ...payload, id }) : this.store.addTransaction(payload);
    request.subscribe({
      next: () => this.drawerOpen.set(false),
      error: (err) => this.formError.set(this.feedback.errorMessage(err)),
    });
  }

  closeDrawer() {
    if (this.isDrawerSaving()) return;
    this.drawerOpen.set(false);
    this.formError.set(null);
  }

  isDrawerSaving(): boolean {
    const id = this.editingId();
    if (this.form.recurring) {
      return id ? this.feedback.isPending(`recurring:update:${id}`) : this.feedback.isPending('recurring:create');
    }
    return id ? this.feedback.isPending(`transaction:update:${id}`) : this.feedback.isPending('transaction:create');
  }
}
