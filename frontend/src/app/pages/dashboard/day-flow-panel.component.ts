import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CashEvent, CashTimelineDay, DayFlow, FlowKind, flowKind, isInvoiceDue } from '../../data/cash-timeline';
import { CardPurchase } from '../../data/timeline-lenses';
import { fmtBRL } from '../../data/finance.data';
import { CountUpDirective } from '../../shared/directives/count-up.directive';

export type SlideDirection = 'next' | 'prev' | 'none';

export interface DayJump {
  day: number;
  date: string;
  label: string;
}

const LONG = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long' });
const WEEKDAY = new Intl.DateTimeFormat('pt-BR', { weekday: 'long' });
const SHORT = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' });

@Component({
  selector: 'app-day-flow-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CountUpDirective],
  templateUrl: './day-flow-panel.component.html',
  styleUrls: ['./day-flow-panel.component.css', './day-flow-bridge.css', './day-panel-extra.css'],
})
export class DayFlowPanelComponent {
  readonly day = input.required<CashTimelineDay>();
  readonly flow = input.required<DayFlow>();
  readonly today = input.required<string>();
  readonly lastDay = input.required<number>();
  readonly direction = input<SlideDirection>('none');
  readonly previousActive = input<DayJump | null>(null);
  readonly nextActive = input<DayJump | null>(null);
  readonly referenceDate = input<string | null>(null);
  /** Card purchases made on this day: shown apart, they don't move the balance. */
  readonly purchases = input<CardPurchase[]>([]);
  readonly categoryLabel = input.required<(category: string) => string>();
  readonly categoryTone = input.required<(category: string) => string>();

  readonly daySelect = output<number>();
  readonly newTransaction = output<void>();

  readonly expanded = signal<string | null>(null);
  readonly fmtBRL = fmtBRL;

  readonly title = computed(() => LONG.format(this.date()));
  readonly weekday = computed(() => WEEKDAY.format(this.date()));
  readonly phase = computed(() => {
    const day = this.day();
    if (day.isToday) return { label: 'Hoje', tone: 'today' };
    return day.isPlanned ? { label: 'Previsto', tone: 'planned' } : { label: 'Realizado', tone: 'past' };
  });

  readonly delta = computed(() => {
    const { start, end } = this.flow();
    return start === null || end === null ? null : Math.round((end - start) * 100) / 100;
  });

  readonly split = computed(() => {
    const { income, expense } = this.flow();
    const total = income - expense;
    return {
      income: total ? (income / total) * 100 : 0,
      expense: total ? (-expense / total) * 100 : 0,
      incomeCount: this.day().events.filter((event) => event.amount > 0).length,
      expenseCount: this.day().events.filter((event) => event.amount < 0).length,
    };
  });

  /** Horizontal scale shared by every row of the balance bridge. */
  readonly bridge = computed(() => {
    const { start, end, steps } = this.flow();
    if (start === null || end === null) return null;
    const values = [start, end, ...steps.map((step) => step.after as number)];
    let lo = Math.min(...values);
    let hi = Math.max(...values);
    if (hi === lo) {
      lo -= 1;
      hi += 1;
    }
    const pad = (hi - lo) * 0.06;
    lo -= pad;
    hi += pad;
    const pos = (value: number) => ((value - lo) / (hi - lo)) * 100;
    return {
      start: pos(start),
      end: pos(end),
      steps: steps.map((step) => {
        const from = pos(Math.min(step.before as number, step.after as number));
        const to = pos(Math.max(step.before as number, step.after as number));
        return { ...step, left: from, width: Math.max(1.2, to - from), marker: pos(step.before as number) };
      }),
    };
  });

  /** Rows used when the balance is unknown for the day (before the saldo-base). */
  readonly looseEvents = computed(() => this.flow().outside.filter((item) => item.reason === 'before-base'));
  readonly overdueEvents = computed(() => this.flow().outside.filter((item) => item.reason === 'overdue'));

  private date(): Date {
    return new Date(this.day().date + 'T12:00:00');
  }

  toggle(id: string): void {
    this.expanded.update((current) => (current === id ? null : id));
  }

  kindLabel(kind: FlowKind): string {
    return { income: 'Entrada', expense: 'Saída', invoice: 'Fatura de cartão', adjustment: 'Ajuste' }[kind];
  }

  kindOf(event: CashEvent): FlowKind {
    return flowKind(event);
  }

  status(event: CashEvent): { label: string; tone: string } {
    if (event.status === 'done') return { label: 'Realizado', tone: 'done' };
    if (event.date < this.today()) return { label: 'Em atraso', tone: 'late' };
    if (isInvoiceDue(event)) return { label: 'Vencimento', tone: 'pending' };
    return { label: event.status === 'projected' ? 'Previsto' : 'Agendado', tone: 'pending' };
  }

  origin(event: CashEvent): string {
    if (isInvoiceDue(event)) return `Fatura prevista${event.cardName ? ' · ' + event.cardName : ''}`;
    if (event.type === 'invoice_payment') return `Pagamento de fatura${event.cardName ? ' · ' + event.cardName : ''}`;
    if (event.type === 'settlement') return 'Acerto';
    if (event.recurringId) return 'Recorrente';
    return 'Lançamento avulso';
  }

  link(event: CashEvent | null): string {
    return event && (isInvoiceDue(event) || event.type === 'invoice_payment') ? '/cartoes' : '/lancamentos';
  }

  readonly purchaseTotal = computed(() => this.purchases().reduce((sum, p) => sum + p.amount, 0));

  ddmm(date: string): string {
    return `${date.slice(8, 10)}/${date.slice(5, 7)}`;
  }

  shortDate(date: string): string {
    return SHORT.format(new Date(date + 'T12:00:00')).replace('.', '');
  }

  referenceLabel(): string {
    const date = this.referenceDate();
    return date ? `${date.slice(8, 10)}/${date.slice(5, 7)}` : '';
  }
}
