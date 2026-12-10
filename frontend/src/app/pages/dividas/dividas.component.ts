import { Component, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TopbarComponent } from '../../shared/topbar/topbar.component';
import { CurrencyInputDirective } from '../../shared/directives/currency-input.directive';
import { HelpTipComponent } from '../../shared/help-tip/help-tip.component';
import { FinanceStoreService } from '../../services/finance-store.service';
import { CalendarService } from '../../services/calendar.service';
import { UiFeedbackService } from '../../services/ui-feedback.service';
import { ConfirmService } from '../../services/confirm.service';
import { CategoryKey, Debt, DebtInstallment, fmtBRL } from '../../data/finance.data';
import { DebtInsights, debtInsights, lastPendingInstallments } from '../../data/debt-insights';

type DebtFilter = 'active' | 'settled' | 'all';

@Component({
  selector: 'app-dividas',
  standalone: true,
  imports: [TopbarComponent, FormsModule, CurrencyInputDirective, RouterLink, HelpTipComponent],
  templateUrl: './dividas.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./dividas.component.css', './dividas-forms.css'],
})
export class DividasComponent {
  private store = inject(FinanceStoreService);
  private feedback = inject(UiFeedbackService);
  private confirm = inject(ConfirmService);
  readonly calendar = inject(CalendarService);

  readonly monthLabel = this.calendar.monthLabel;
  readonly fmtBRL = fmtBRL;
  readonly debts = this.store.debts;
  readonly cards = this.store.cards;
  readonly categoryMap = this.store.categoryMap;
  readonly expandedDebtId = signal<string | null>(null);
  readonly filter = signal<DebtFilter>('active');

  readonly categoryEntries = computed(() => {
    const map = this.categoryMap();
    return Object.keys(map)
      .filter((slug) => map[slug].kind === 'expense')
      .map((slug) => ({ slug, ...map[slug] }))
      .sort((a, b) => a.label.localeCompare(b.label));
  });

  readonly metricsById = computed(() => new Map(this.debts().map((debt) => [debt.id, debtInsights(debt)] as const)));

  readonly summary = computed(() => {
    const debts = this.debts();
    const insights = this.metricsById();
    const active = debts.filter((debt) => (insights.get(debt.id)?.remainingAmount ?? 0) > 0);
    const payoffDates = active
      .map((debt) => insights.get(debt.id)?.projectedPayoffDate)
      .filter((date): date is string => !!date)
      .sort();

    return {
      activeCount: active.length,
      originalAmount: this.sum(debts.map((debt) => debt.originalAmount)),
      contractedAmount: this.sum(debts.map((debt) => debt.totalAmount)),
      paidAmount: this.sum(debts.map((debt) => insights.get(debt.id)?.paidAmount ?? 0)),
      remainingAmount: this.sum(active.map((debt) => insights.get(debt.id)?.remainingAmount ?? 0)),
      projectedTotalAmount: this.sum(debts.map((debt) => insights.get(debt.id)?.projectedTotalAmount ?? 0)),
      savedAmount: this.sum(debts.map((debt) => insights.get(debt.id)?.savedAmount ?? 0)),
      projectedPayoffDate: payoffDates.at(-1) ?? null,
    };
  });

  readonly visibleDebts = computed(() => {
    const filter = this.filter();
    const metrics = this.metricsById();
    return [...this.debts()]
      .filter((debt) => {
        const active = (metrics.get(debt.id)?.remainingAmount ?? 0) > 0;
        return filter === 'all' || (filter === 'active' ? active : !active);
      })
      .sort(
        (a, b) =>
          Number(b.priority) - Number(a.priority) ||
          Number((metrics.get(b.id)?.remainingAmount ?? 0) > 0) -
            Number((metrics.get(a.id)?.remainingAmount ?? 0) > 0) ||
          a.label.localeCompare(b.label),
      );
  });

  readonly advanceOpen = signal(false);
  readonly advanceDebtId = signal<string | null>(null);
  readonly advanceFormError = signal<string | null>(null);
  advanceForm = {
    quantity: 1,
    paidAmount: 0,
    date: this.calendar.today(),
  };

  readonly advanceDebt = computed(() => {
    const id = this.advanceDebtId();
    return id ? (this.debts().find((debt) => debt.id === id) ?? null) : null;
  });

  readonly addOpen = signal(false);
  readonly addFormError = signal<string | null>(null);
  addForm = {
    label: '',
    creditor: '',
    originalAmount: 0,
    totalInstallments: 12,
    currentInstallment: 1,
    monthlyAmount: 0,
    nextDueDate: '',
    category: 'emprestimo' as CategoryKey,
    cardId: null as string | null,
    priority: true,
    payrollDeducted: false,
    settlement: false,
  };

  setFilter(filter: DebtFilter): void {
    this.filter.set(filter);
  }

  openAdd(): void {
    const loanCategory = this.categoryEntries().find((category) => category.slug === 'emprestimo');
    const firstCategory = (loanCategory?.slug ?? this.categoryEntries()[0]?.slug ?? 'emprestimo') as CategoryKey;
    this.addForm = {
      label: '',
      creditor: '',
      originalAmount: 0,
      totalInstallments: 12,
      currentInstallment: 1,
      monthlyAmount: 0,
      nextDueDate: this.calendar.today(),
      category: firstCategory,
      cardId: null,
      priority: true,
      payrollDeducted: false,
      settlement: false,
    };
    this.addFormError.set(null);
    this.addOpen.set(true);
  }

  setPayrollDeducted(checked: boolean): void {
    this.addForm.payrollDeducted = checked;
    if (checked) this.addForm.settlement = false;
  }

  setSettlement(checked: boolean): void {
    this.addForm.settlement = checked;
    if (checked) this.addForm.payrollDeducted = false;
  }

  closeAdd(): void {
    if (this.isAddSaving()) return;
    this.addOpen.set(false);
    this.addFormError.set(null);
  }

  saveAdd(): void {
    if (this.isAddSaving()) return;
    this.addFormError.set(null);
    if (!this.addForm.label.trim() || !this.addForm.creditor.trim()) {
      this.rejectAdd('Informe um nome para o empréstimo e o banco ou credor.');
      return;
    }
    if (this.addForm.originalAmount <= 0 || this.addForm.totalInstallments < 1 || this.addForm.monthlyAmount <= 0) {
      this.rejectAdd('Informe valores positivos para o valor recebido, parcelas e valor mensal.');
      return;
    }
    if (this.addForm.currentInstallment < 1 || this.addForm.currentInstallment > this.addForm.totalInstallments) {
      this.rejectAdd('A parcela atual deve ficar entre 1 e o total de parcelas.');
      return;
    }
    if (!this.addForm.nextDueDate) {
      this.rejectAdd('Informe o próximo vencimento.');
      return;
    }

    this.store
      .addDebt({
        label: this.addForm.label.trim(),
        creditor: this.addForm.creditor.trim(),
        originalAmount: this.addForm.originalAmount,
        totalAmount: this.contractedAmount(),
        totalInstallments: this.addForm.totalInstallments,
        paidInstallments: this.addForm.currentInstallment - 1,
        monthlyAmount: this.addForm.monthlyAmount,
        nextDueDate: this.addForm.nextDueDate,
        category: this.addForm.category,
        cardId: this.addForm.cardId,
        priority: this.addForm.priority,
        payrollDeducted: this.addForm.payrollDeducted,
        settlement: this.addForm.settlement,
      })
      .subscribe({
        next: () => this.addOpen.set(false),
        error: (err) => this.addFormError.set(this.feedback.errorMessage(err)),
      });
  }

  payInstallment(debtId: string): void {
    if (this.feedback.isPending(`debt:pay:${debtId}`)) return;
    this.store.payDebtNext(debtId).subscribe({ error: () => {} });
  }

  toggleInstallments(debtId: string): void {
    this.expandedDebtId.set(this.expandedDebtId() === debtId ? null : debtId);
  }

  openAdvance(debtId: string): void {
    this.advanceDebtId.set(debtId);
    this.advanceForm = { quantity: 1, paidAmount: 0, date: this.calendar.today() };
    this.advanceFormError.set(null);
    this.advanceOpen.set(true);
  }

  closeAdvance(): void {
    if (this.isAdvanceSaving()) return;
    this.advanceOpen.set(false);
    this.advanceFormError.set(null);
  }

  setAdvanceQuantity(value: number): void {
    const max = this.pendingInstallments(this.advanceDebt()).length;
    this.advanceForm.quantity = Math.min(Math.max(Math.trunc(Number(value) || 1), 1), max);
  }

  saveAdvance(): void {
    if (this.isAdvanceSaving()) return;
    const debt = this.advanceDebt();
    const selection = debt
      ? lastPendingInstallments(debt, this.advanceForm.quantity)
      : { installments: [], plannedAmount: 0 };
    this.advanceFormError.set(null);

    if (!debt || selection.installments.length === 0) {
      this.rejectAdvance('Escolha ao menos uma parcela para antecipar.');
      return;
    }
    if (this.advanceForm.paidAmount <= 0) {
      this.rejectAdvance('Informe o valor real cobrado pelo banco.');
      return;
    }
    if (this.advanceForm.paidAmount > selection.plannedAmount) {
      this.rejectAdvance('O valor pago não pode superar o valor planejado das parcelas selecionadas.');
      return;
    }
    if (!this.advanceForm.date) {
      this.rejectAdvance('Informe a data da antecipação.');
      return;
    }

    this.store
      .advanceDebtInstallments(
        debt.id,
        selection.installments.map((installment) => installment.id),
        this.advanceForm.paidAmount,
        this.advanceForm.date,
      )
      .subscribe({
        next: () => this.advanceOpen.set(false),
        error: (err) => this.advanceFormError.set(this.feedback.errorMessage(err)),
      });
  }

  metrics(debt: Debt): DebtInsights {
    return this.metricsById().get(debt.id) ?? debtInsights(debt);
  }

  pendingInstallments(debt: Debt | null): DebtInstallment[] {
    return debt ? debt.installments.filter((installment) => installment.status === 'pending') : [];
  }

  selectedAdvanceInstallments(): DebtInstallment[] {
    const debt = this.advanceDebt();
    return debt ? lastPendingInstallments(debt, this.advanceForm.quantity).installments : [];
  }

  advancePlannedAmount(): number {
    const debt = this.advanceDebt();
    return debt ? lastPendingInstallments(debt, this.advanceForm.quantity).plannedAmount : 0;
  }

  advanceSavings(): number {
    return Math.max(0, this.advancePlannedAmount() - this.advanceForm.paidAmount);
  }

  advanceSequenceLabel(): string {
    const installments = this.selectedAdvanceInstallments();
    if (!installments.length) return '-';
    const first = installments[0].sequenceNo;
    const last = installments.at(-1)!.sequenceNo;
    return first === last ? `#${first}` : `#${first} a #${last}`;
  }

  advanceProjectedPayoffDate(): string {
    const selectedIds = new Set(this.selectedAdvanceInstallments().map((installment) => installment.id));
    const remaining = this.pendingInstallments(this.advanceDebt())
      .filter((installment) => !selectedIds.has(installment.id))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    return remaining.length ? this.formatDate(remaining.at(-1)!.dueDate, true) : 'Agora';
  }

  contractedAmount(): number {
    return this.sum([this.addForm.monthlyAmount * this.addForm.totalInstallments]);
  }

  /** Custo contratado acima do valor recebido (juros embutidos nas parcelas). */
  interestCost(): number {
    return Math.max(0, this.contractedAmount() - (this.addForm.originalAmount || 0));
  }

  async removeDebt(debt: Debt): Promise<void> {
    if (this.feedback.isPending(`debt:remove:${debt.id}`)) return;
    const ok = await this.confirm.ask({
      title: 'Excluir empréstimo?',
      message: `"${debt.label}" e todo o cronograma de parcelas serão removidos. ` + 'Esta ação não pode ser desfeita.',
      confirmLabel: 'Excluir',
      tone: 'danger',
    });
    if (!ok) return;
    if (this.expandedDebtId() === debt.id) this.expandedDebtId.set(null);
    this.store.removeDebt(debt.id).subscribe({ error: () => {} });
  }

  paidPercent(debt: Debt): number {
    return this.metrics(debt).progressPercent;
  }

  isDebtPaying(debtId: string): boolean {
    return this.feedback.isPending(`debt:pay:${debtId}`);
  }

  isAdvanceSaving(): boolean {
    const debtId = this.advanceDebtId();
    return !!debtId && this.feedback.isPending(`debt:advance:${debtId}`);
  }

  isAddSaving(): boolean {
    return this.feedback.isPending('debt:create');
  }

  installmentStatusLabel(status: DebtInstallment['status']): string {
    if (status === 'advanced') return 'Antecipada';
    if (status === 'paid') return 'Paga';
    return 'Pendente';
  }

  installmentSavings(debt: Debt, installment: DebtInstallment): number {
    if (installment.status !== 'advanced') return 0;
    const group = installment.transactionId
      ? debt.installments.filter(
          (item) => item.status === 'advanced' && item.transactionId === installment.transactionId,
        )
      : [installment];
    const owner = group.find((item) => (item.paidAmount ?? 0) > 0) ?? group[0];
    if (owner.id !== installment.id) return 0;
    return Math.max(
      0,
      this.sum(group.map((item) => item.plannedAmount)) - this.sum(group.map((item) => item.paidAmount ?? 0)),
    );
  }

  formatDate(value?: string | null, monthOnly = false): string {
    if (!value) return 'Quitado';
    const date = new Date(`${value}T12:00:00`);
    return new Intl.DateTimeFormat(
      'pt-BR',
      monthOnly ? { month: 'short', year: 'numeric' } : { day: '2-digit', month: '2-digit', year: 'numeric' },
    )
      .format(date)
      .replace('.', '');
  }

  private rejectAdd(message: string): void {
    this.addFormError.set(message);
    this.feedback.warning('Revise o empréstimo.', message);
  }

  private rejectAdvance(message: string): void {
    this.advanceFormError.set(message);
    this.feedback.warning('Revise a antecipação.', message);
  }

  private sum(values: number[]): number {
    return Math.round(values.reduce((total, value) => total + value, 0) * 100) / 100;
  }
}
