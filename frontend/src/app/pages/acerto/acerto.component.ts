import { Component, computed, effect, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TopbarComponent } from '../../shared/topbar/topbar.component';
import { CurrencyInputDirective } from '../../shared/directives/currency-input.directive';
import { HelpTipComponent } from '../../shared/help-tip/help-tip.component';
import { FinanceStoreService } from '../../services/finance-store.service';
import { CalendarService } from '../../services/calendar.service';
import { UiFeedbackService } from '../../services/ui-feedback.service';
import { ConfirmService } from '../../services/confirm.service';
import { SettlementsApiService, SettlementMonth, SettlementSummary } from '../../services/api/settlements-api.service';
import { fmtBRL } from '../../data/finance.data';

@Component({
  selector: 'app-acerto',
  standalone: true,
  imports: [TopbarComponent, FormsModule, CurrencyInputDirective, HelpTipComponent],
  templateUrl: './acerto.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './acerto.component.css',
})
export class AcertoComponent {
  private api = inject(SettlementsApiService);
  private store = inject(FinanceStoreService);
  private feedback = inject(UiFeedbackService);
  private confirm = inject(ConfirmService);
  readonly calendar = inject(CalendarService);

  readonly fmtBRL = fmtBRL;
  readonly monthLabel = this.calendar.monthLabel;

  private readonly loadedData = signal<SettlementMonth | null>(null);
  readonly data = computed(() => {
    const data = this.loadedData();
    return data?.monthKey === this.calendar.selectedMonth() ? data : null;
  });
  private readonly reload = signal(0);
  private readonly confirming = signal(false);
  readonly loading = signal(false);
  readonly history = signal<SettlementSummary[]>([]);

  readonly debits = computed(() => (this.data()?.items ?? []).filter((i) => i.amount > 0));
  readonly credits = computed(() => (this.data()?.items ?? []).filter((i) => i.amount < 0));
  readonly isConfirmed = computed(() => this.data()?.status === 'confirmed');
  readonly canConfirm = computed(() => {
    const d = this.data();
    return !!d && !this.loading() && !this.confirming() && d.status === 'preview' && d.items.length > 0;
  });

  private readonly confirmMonth = signal<string | null>(null);
  readonly confirmOpen = computed(() => this.confirmMonth() === this.calendar.selectedMonth() && !!this.data());
  readonly confirmError = signal<string | null>(null);
  confirmForm = this.blankConfirmForm();

  constructor() {
    effect((onCleanup) => {
      this.reload();
      const request = this.load(this.calendar.selectedMonth());
      onCleanup(() => request.unsubscribe());
    });
    this.loadHistory();
  }

  private blankConfirmForm() {
    return {
      date: this.calendar.today(),
      adjustment: 0,
      adjustmentKind: 'add' as 'add' | 'subtract',
      adjustmentLabel: '',
    };
  }

  private load(monthKey: string) {
    this.loadedData.set(null);
    this.confirmMonth.set(null);
    this.loading.set(true);
    return this.feedback
      .track(`settlement:load:${monthKey}`, this.api.month(monthKey), {
        error: 'Não foi possível carregar o acerto do mês.',
      })
      .subscribe({
        next: (data) => {
          this.loadedData.set(data);
          this.loading.set(false);
        },
        error: () => this.loading.set(false),
      });
  }

  private loadHistory(): void {
    this.api.list().subscribe({
      next: (list) => this.history.set(list),
      error: () => {},
    });
  }

  openConfirm(): void {
    if (!this.canConfirm()) return;
    this.confirmForm = this.blankConfirmForm();
    this.confirmError.set(null);
    this.confirmMonth.set(this.calendar.selectedMonth());
  }

  closeConfirm(): void {
    if (this.isConfirming()) return;
    this.confirmMonth.set(null);
    this.confirmError.set(null);
  }

  saveConfirm(): void {
    const month = this.confirmMonth();
    if (!month || !this.confirmOpen() || !this.canConfirm()) return;
    this.confirmError.set(null);

    const adjustment =
      this.confirmForm.adjustment > 0
        ? this.confirmForm.adjustmentKind === 'add'
          ? this.confirmForm.adjustment
          : -this.confirmForm.adjustment
        : null;

    const request = this.api.confirm(month, {
      date: this.confirmForm.date || this.calendar.today(),
      adjustment,
      adjustmentLabel: this.confirmForm.adjustmentLabel.trim() || null,
    });

    this.confirming.set(true);
    this.feedback
      .track(`settlement:confirm:${month}`, request, {
        success: 'Acerto confirmado. Pix registrado no caixa.',
        error: 'Não foi possível confirmar o acerto.',
      })
      .subscribe({
        next: () => {
          this.confirming.set(false);
          if (this.calendar.selectedMonth() === month) {
            this.confirmMonth.set(null);
            this.loadedData.set(null);
            this.reload.update((value) => value + 1);
          }
          this.loadHistory();
          this.store.refreshAfterSettlement().subscribe({ error: () => {} });
        },
        error: (err) => {
          this.confirming.set(false);
          if (this.confirmMonth() === month) this.confirmError.set(this.feedback.errorMessage(err));
        },
      });
  }

  async undo(): Promise<void> {
    const month = this.calendar.selectedMonth();
    if (this.isUndoing() || !this.isConfirmed()) return;
    const ok = await this.confirm.ask({
      title: 'Desfazer acerto?',
      message: `O Pix registrado de ${this.monthLabel()} será removido e as parcelas voltam a pendentes.`,
      confirmLabel: 'Desfazer acerto',
      tone: 'danger',
    });
    if (!ok || month !== this.calendar.selectedMonth() || !this.isConfirmed() || this.isUndoing()) return;

    this.feedback
      .track(`settlement:undo:${month}`, this.api.undo(month), {
        success: 'Acerto desfeito.',
        error: 'Não foi possível desfazer o acerto.',
      })
      .subscribe({
        next: () => {
          if (this.calendar.selectedMonth() === month) {
            this.loadedData.set(null);
            this.reload.update((value) => value + 1);
          }
          this.loadHistory();
          this.store.refreshAfterSettlement().subscribe({ error: () => {} });
        },
        error: () => {},
      });
  }

  isConfirming(): boolean {
    return this.confirming();
  }

  isUndoing(): boolean {
    return this.feedback.isPending(`settlement:undo:${this.calendar.selectedMonth()}`);
  }

  shortDate(iso: string | null): string {
    if (!iso) return '—';
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y.slice(2)}`;
  }

  monthKeyLabel(monthKey: string): string {
    const [year, month] = monthKey.split('-').map(Number);
    return new Date(year, month - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  }
}
