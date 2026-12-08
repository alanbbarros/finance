import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { CashTimelineDay, daysBetween } from '../../data/cash-timeline';
import { CardLane, Commitment, Lens, SpendDay, SpendSeries, invoiceCycle } from '../../data/timeline-lenses';
import { fmtBRL } from '../../data/finance.data';
import { CountUpDirective } from '../../shared/directives/count-up.directive';
import { DayJump, SlideDirection } from './day-flow-panel.component';

const LONG = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long' });
const WEEKDAY = new Intl.DateTimeFormat('pt-BR', { weekday: 'long' });
const SHORT = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' });

const STATUS: Record<Commitment['status'], { label: string; tone: string }> = {
  paid: { label: 'Pago', tone: 'done' },
  pending: { label: 'A pagar', tone: 'pending' },
  late: { label: 'Em atraso', tone: 'late' },
  projected: { label: 'Previsto', tone: 'pending' },
  info: { label: 'Fora da conta', tone: 'info' },
};

const VIA: Record<Commitment['via'], string> = {
  conta: 'Sai da conta',
  cartao: 'Entra na fatura do cartão',
  acerto: 'Quitado no acerto',
  folha: 'Descontado em folha',
};

/** Day panel for the Gastos, Compromissos and Cartões lenses (Caixa keeps the balance bridge). */
@Component({
  selector: 'app-day-lens-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, DecimalPipe, CountUpDirective],
  templateUrl: './day-lens-panel.component.html',
  styleUrls: ['./day-flow-panel.component.css', './day-flow-bridge.css', './day-panel-extra.css'],
})
export class DayLensPanelComponent {
  /** Caixa has its own panel (the balance bridge); this one covers the other lenses. */
  readonly lens = input.required<Lens>();
  readonly day = input.required<CashTimelineDay>();
  readonly today = input.required<string>();
  readonly lastDay = input.required<number>();
  readonly direction = input<SlideDirection>('none');
  readonly previousActive = input<DayJump | null>(null);
  readonly nextActive = input<DayJump | null>(null);
  readonly spend = input.required<SpendSeries>();
  readonly spendDay = input<SpendDay | null>(null);
  readonly previousSpend = input.required<SpendSeries>();
  readonly commitments = input<Commitment[]>([]);
  readonly lanes = input<CardLane[]>([]);
  readonly categoryLabel = input.required<(category: string) => string>();
  readonly categoryTone = input.required<(category: string) => string>();

  readonly daySelect = output<number>();
  readonly newTransaction = output<void>();
  readonly fmtBRL = fmtBRL;

  readonly title = computed(() => LONG.format(this.date()));
  readonly weekday = computed(() => WEEKDAY.format(this.date()));
  readonly phase = computed(() => {
    const day = this.day();
    if (day.isToday) return { label: 'Hoje', tone: 'today' };
    return day.isPlanned ? { label: 'Previsto', tone: 'planned' } : { label: 'Realizado', tone: 'past' };
  });

  // ─── Gastos ─────────────────────────────────────────────────────────────

  readonly gastos = computed(() => {
    const day = this.spendDay();
    const series = this.spend();
    const total = day?.total ?? 0;
    const average = series.dailyAverage;
    const prev = this.previousSpend().days;
    const prevCumulative = prev[Math.min(this.day().day, prev.length) - 1]?.cumulative ?? 0;
    const byCategory = new Map<string, number>();
    for (const item of day?.items ?? [])
      byCategory.set(item.category, (byCategory.get(item.category) ?? 0) + item.amount);
    const categories = [...byCategory.entries()]
      .map(([category, amount]) => ({ category, amount, share: total ? (amount / total) * 100 : 0 }))
      .sort((a, b) => b.amount - a.amount);
    return {
      total,
      items: day?.items ?? [],
      cumulative: day?.cumulative ?? 0,
      share: series.total ? ((day?.cumulative ?? 0) / series.total) * 100 : 0,
      prevCumulative,
      vsAverage: average && total && Math.abs(total - average) >= 0.5 ? total - average : null,
      atAverage: !!average && !!total && Math.abs(total - average) < 0.5,
      categories,
    };
  });

  // ─── Compromissos ───────────────────────────────────────────────────────

  readonly agenda = computed(() => {
    const items = this.commitments();
    const out = items.filter((i) => i.amount < 0 && i.status !== 'info');
    const due = out.filter((i) => i.status !== 'paid').reduce((s, i) => s + i.amount, 0);
    const paid = out.filter((i) => i.status === 'paid').reduce((s, i) => s + i.amount, 0);
    const income = items.filter((i) => i.amount > 0).reduce((s, i) => s + i.amount, 0);
    return { items, due, paid, income, diff: daysBetween(this.today(), this.day().date) };
  });

  // ─── Cartões ────────────────────────────────────────────────────────────

  readonly cartoes = computed(() => {
    const index = this.day().day;
    const date = this.day().date;
    const purchases = this.lanes().flatMap((lane) => lane.purchases.filter((p) => p.index === index));
    const events: {
      key: string;
      kind: 'close' | 'due' | 'best';
      color: string;
      title: string;
      detail: string;
      amount: number | null;
      tone?: string;
    }[] = [];
    for (const lane of this.lanes()) {
      const { card } = lane;
      for (const close of lane.closes.filter((c) => c.index === index)) {
        const total = lane.invoice[index - 1] ?? 0;
        events.push({
          key: `close:${card.id}`,
          kind: 'close',
          color: card.color,
          title: `Fatura ${card.name} fecha`,
          detail: `Vence em ${this.ddmm(close.dueDate)}`,
          amount: total ? -total : null,
        });
      }
      for (const due of lane.dues.filter((d) => d.index === index)) {
        events.push({
          key: `due:${card.id}`,
          kind: 'due',
          color: card.color,
          title: `Fatura ${card.name} vence`,
          detail: due.status === 'paid' ? 'Paga' : due.status === 'late' ? 'Em atraso' : 'Sai da conta neste dia',
          amount: -due.amount,
          tone: due.status,
        });
      }
      if (lane.bestDays.includes(index)) {
        const dueDate = invoiceCycle(card, date).dueDate;
        events.push({
          key: `best:${card.id}`,
          kind: 'best',
          color: card.color,
          title: `Melhor dia no ${card.name}`,
          detail: `Compras de hoje só são pagas em ${this.ddmm(dueDate)} — ${daysBetween(date, dueDate)} dias`,
          amount: null,
        });
      }
    }
    const open = this.lanes()
      .map((lane) => ({ card: lane.card, value: lane.invoice[index - 1] ?? 0 }))
      .filter((item) => item.value > 0);
    const maxOpen = Math.max(1, ...open.map((item) => item.value));
    return {
      purchases,
      total: purchases.reduce((s, p) => s + p.amount, 0),
      events,
      open: open.map((item) => ({ ...item, pct: (item.value / maxOpen) * 100 })),
    };
  });

  readonly empty = computed(() => {
    switch (this.lens()) {
      case 'gastos':
        return !this.gastos().items.length;
      case 'compromissos':
        return !this.agenda().items.length;
      case 'cartoes':
        return !this.cartoes().purchases.length && !this.cartoes().events.length;
      default:
        return true;
    }
  });

  status(item: Commitment) {
    return STATUS[item.status];
  }

  via(item: Commitment): string {
    return VIA[item.via];
  }

  countdown(days: number): string {
    if (days === 0) return 'hoje';
    if (days === 1) return 'amanhã';
    if (days === -1) return 'ontem';
    return days > 0 ? `em ${days} dias` : `há ${-days} dias`;
  }

  ddmm(date: string): string {
    return `${date.slice(8, 10)}/${date.slice(5, 7)}`;
  }

  shortDate(date: string): string {
    return SHORT.format(new Date(date + 'T12:00:00')).replace('.', '');
  }

  private date(): Date {
    return new Date(this.day().date + 'T12:00:00');
  }
}
