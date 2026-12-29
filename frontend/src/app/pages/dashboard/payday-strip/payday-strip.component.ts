import { Component, computed, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { addDays, daysBetween } from '../../../data/cash-timeline';
import { daysInMonth, fmtBRL } from '../../../data/finance.data';
import { PAYDAYS, PaydayCheckpoint, PaydayFlow, PaydayOutlook } from '../../../data/paydays';
import { UpcomingGroup } from '../../../data/timeline-lenses';
import type { FreeUntilIncome } from '../../../services/api/projection-api.service';
import { CountUpDirective } from '../../../shared/directives/count-up.directive';
import { TipDirective } from '../../../shared/directives/tip.directive';
import { ddmm } from '../timeline/timeline-frame';

const WEEKDAY = new Intl.DateTimeFormat('pt-BR', { weekday: 'short' });
/** Linhas de contas no bloco "até o próximo pagamento" antes de resumir. */
const DUE_LINES = 5;

interface ChartDot {
  x: number;
  y: number;
  tone: string;
}

/**
 * Topo da Visão no computador: o saldo de hoje e o ciclo até o próximo dia de
 * pagamento, ao lado de uma tabela com os próximos dias 15 e 30 — saldo no fim
 * do dia, o pior momento do ciclo e o que entra e sai em cada um.
 */
@Component({
  selector: 'app-payday-strip',
  standalone: true,
  imports: [CountUpDirective, TipDirective, RouterLink],
  templateUrl: './payday-strip.component.html',
  styleUrls: ['./payday-strip.css', './payday-table.css', './payday-chart.css'],
})
export class PaydayStripComponent {
  readonly balance = input<number | null>(null);
  /** Quanto vence hoje e ainda não foi pago (negativo). */
  readonly dueToday = input(0);
  /** null = a primeira resposta do backend ainda não chegou (ou falhou). */
  readonly free = input<(FreeUntilIncome & { daysToIncome: number | null }) | null>(null);
  /** Contas que o "livre" desconta (atrasadas primeiro). */
  readonly due = input<UpcomingGroup[]>([]);
  readonly outlook = input<PaydayOutlook | null>(null);
  readonly loading = input(false);
  readonly today = input.required<string>();
  readonly selectedDate = input<string | null>(null);

  readonly openDate = output<string>();

  readonly hovered = signal<number | null>(null);

  readonly ddmm = ddmm;
  readonly fmtBRL = fmtBRL;

  readonly points = computed(() => this.outlook()?.checkpoints ?? []);
  readonly columns = computed(() => this.points().length);

  /** Ciclo em andamento: do último dia de pagamento até o próximo. */
  readonly cycle = computed(() => {
    const next = this.points()[0];
    if (!next) return null;
    const today = this.today();
    const day = Number(today.slice(8, 10));
    const month = today.slice(0, 7);
    let start: string;
    if (day > PAYDAYS[0]) {
      start = `${month}-${String(PAYDAYS[0]).padStart(2, '0')}`;
    } else {
      const prev = addDays(`${month}-01`, -1).slice(0, 7);
      start = `${prev}-${String(Math.min(PAYDAYS[1], daysInMonth(prev))).padStart(2, '0')}`;
    }
    const length = Math.max(1, daysBetween(start, next.date));
    const elapsed = Math.min(length, Math.max(0, daysBetween(start, today)));
    const progress = elapsed / length;
    return { start, end: next.date, daysLeft: next.daysAway, progress, pct: Math.round(progress * 100) };
  });

  /** Contas até o próximo dinheiro, uma por linha; faturas do mesmo dia juntas. */
  readonly dueLines = computed(() => {
    const lines: { key: string; date: string; late: boolean; label: string; amount: number; tip: string }[] = [];
    for (const group of this.due()) {
      const invoices = group.items.filter((item) => item.kind === 'invoice');
      const single = invoices.length > 1 ? group.items.filter((item) => item.kind !== 'invoice') : group.items;
      if (invoices.length > 1) {
        lines.push({
          key: `${group.key}:invoices`,
          date: group.date,
          late: group.late,
          label: `${invoices.length} faturas de cartão`,
          amount: invoices.reduce((s, item) => s - item.amount, 0),
          tip: invoices.map((item) => `${item.label} · ${fmtBRL(-item.amount)}`).join(' · '),
        });
      }
      for (const item of single) {
        lines.push({
          key: item.id,
          date: item.date,
          late: group.late,
          label: item.label,
          amount: -item.amount,
          tip: '',
        });
      }
    }
    return lines.sort((a, b) => Number(b.late) - Number(a.late) || a.date.localeCompare(b.date));
  });

  readonly shownLines = computed(() => this.dueLines().slice(0, DUE_LINES));
  readonly hiddenLines = computed(() => {
    const rest = this.dueLines().slice(DUE_LINES);
    return rest.length ? { count: rest.length, total: rest.reduce((s, l) => s + l.amount, 0) } : null;
  });

  /** Quanto dá para gastar por dia até o dinheiro entrar. */
  readonly perDay = computed(() => {
    const free = this.free();
    if (!free || free.free === null || free.free <= 0 || !free.daysToIncome) return null;
    return free.free / free.daysToIncome;
  });

  readonly summary = computed(() => {
    const points = this.points();
    const last = points[points.length - 1];
    const balance = this.balance();
    if (!last || last.balance === null || balance === null) return null;
    return { end: last.date, from: balance, to: last.balance, change: last.balance - balance };
  });

  /** Uma frase sobre a saúde de todos os ciclos da tabela. */
  readonly verdict = computed(() => {
    const points = this.points();
    const short = points.filter((p) => p.tone === 'short');
    const tight = points.filter((p) => p.tone === 'tight');
    const dates = (list: PaydayCheckpoint[]) => list.map((p) => ddmm(p.date)).join(', ');
    if (short.length) return { tone: 'short', text: `Fica negativo antes de ${dates(short)}` };
    if (tight.length) return { tone: 'tight', text: `Apertado antes de ${dates(tight)}` };
    return points.length ? { tone: 'ok', text: 'Folga em todos os ciclos' } : null;
  });

  readonly spendingNote = computed(() => {
    const spending = this.outlook()?.spending;
    if (!spending) return null;
    const { mode, daily, window } = spending;
    if (mode === 'budget') return `Dia a dia pelo teto do Orçamento (hoje, ${fmtBRL(daily ?? 0)} por dia).`;
    if (mode === 'pace')
      return `Dia a dia estimado pelo seu ritmo: ${fmtBRL(daily ?? 0)} por dia, média dos últimos ${window} dias, fora contas fixas.`;
    return null;
  });

  // ─── Gráfico: saldo previsto dia a dia, cada ciclo na largura de uma coluna ───

  private readonly geometry = computed(() => {
    const series = this.outlook()?.series ?? [];
    const points = this.points();
    const n = points.length;
    if (!n || !series.length) return null;
    const today = this.today();
    const xOf = (date: string): number => {
      let prevDate = today;
      let prevX = 0;
      for (let k = 0; k < n; k++) {
        const x = ((k + 0.5) / n) * 100;
        if (date <= points[k].date) {
          const span = daysBetween(prevDate, points[k].date);
          return span <= 0 ? x : prevX + ((x - prevX) * daysBetween(prevDate, date)) / span;
        }
        prevDate = points[k].date;
        prevX = x;
      }
      return prevX;
    };
    const values = series.map((p) => p.balance);
    const min = Math.min(0, ...values);
    const max = Math.max(...values, 1);
    const pad = (max - min) * 0.12;
    const lo = min - (min < 0 ? pad : 0);
    const hi = max + pad;
    const yOf = (v: number) => ((hi - v) / (hi - lo)) * 100;
    return { xOf, yOf, series };
  });

  readonly chart = computed(() => {
    const g = this.geometry();
    if (!g) return null;
    const pts = g.series.map((p) => `${g.xOf(p.date).toFixed(2)},${g.yOf(p.balance).toFixed(2)}`);
    const zero = g.yOf(0);
    const first = g.xOf(g.series[0].date).toFixed(2);
    const last = g.xOf(g.series[g.series.length - 1].date).toFixed(2);
    return {
      line: `M${pts.join(' L')}`,
      area: `M${first},${zero.toFixed(2)} L${pts.join(' L')} L${last},${zero.toFixed(2)} Z`,
      zero,
      todayY: g.yOf(g.series[0].balance),
      negative: g.series.some((p) => p.balance < 0),
      dots: this.points().map<ChartDot>((p) => ({
        x: g.xOf(p.date),
        y: g.yOf(p.balance ?? 0),
        tone: p.tone,
      })),
      lows: this.points()
        .filter((p) => p.low && p.tone !== 'ok' && p.low.date !== p.date)
        .map((p) => ({ x: g.xOf(p.low!.date), y: g.yOf(p.low!.balance), tone: p.tone })),
    };
  });

  // ─── Textos ───────────────────────────────────────────────────────────────

  weekday(date: string): string {
    return WEEKDAY.format(new Date(date + 'T12:00:00')).replace('.', '');
  }

  when(days: number): string {
    if (days <= 0) return 'hoje';
    if (days === 1) return 'amanhã';
    return `em ${days} dias`;
  }

  money(value: number): string {
    return fmtBRL(value);
  }

  toneLabel(p: PaydayCheckpoint): string {
    if (p.tone === 'short') return 'Falta dinheiro';
    if (p.tone === 'tight') return 'Apertado';
    return 'Folga';
  }

  listTip(title: string, flows: PaydayFlow[]): string {
    if (!flows.length) return '';
    const lines = flows
      .slice(0, 8)
      .map((f) => `${f.late ? 'em atraso' : ddmm(f.date)} · ${f.label} · ${fmtBRL(f.amount)}`);
    const more = flows.length > 8 ? ` · e mais ${flows.length - 8}` : '';
    return `${title}: ${lines.join(' · ')}${more}`;
  }

  balanceTip(p: PaydayCheckpoint): string {
    const plain = p.balanceWithoutSpending;
    const base = `Saldo previsto no fim de ${ddmm(p.date)}`;
    if (plain === null || !p.spending) return `${base}, com o que já está lançado.`;
    return `${base}, já descontando ${fmtBRL(p.spending)} de dia a dia. Só com o que está lançado: ${fmtBRL(plain)}.`;
  }

  lowTip(p: PaydayCheckpoint): string {
    if (!p.low) return '';
    const head =
      p.tone === 'short'
        ? 'O saldo fica negativo neste ciclo.'
        : p.tone === 'tight'
          ? `Abaixo de ${fmtBRL(this.outlook()?.threshold ?? 0)} (10% do que entra por mês).`
          : 'O saldo não chega perto de zero.';
    return `${head} Menor saldo: ${fmtBRL(p.low.balance)} em ${ddmm(p.low.date)}.`;
  }

  changeTip(index: number): string {
    return index === 0 ? 'Diferença para o saldo de hoje' : 'Diferença para o dia de pagamento anterior';
  }

  pointLabel(p: PaydayCheckpoint): string {
    const bal = p.balance === null ? 'sem saldo' : fmtBRL(p.balance);
    return `${ddmm(p.date)}: saldo previsto ${bal}. ${this.toneLabel(p)}. Abrir na linha do tempo.`;
  }
}
