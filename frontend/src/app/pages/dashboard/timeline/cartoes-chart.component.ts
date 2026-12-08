import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { CashTimelineDay, daysBetween } from '../../../data/cash-timeline';
import { CardLane } from '../../../data/timeline-lenses';
import { fmtBRL, fmtBRLshort } from '../../../data/finance.data';
import { Frame, FrameDay, ddmm, longDayLabel, makeFrame, stageSize, tipPlacement } from './timeline-frame';
import { TimelineOverlayComponent } from './timeline-overlay.component';

const PAD = { left: 156, right: 22, top: 34 };
const ROW_MIN = 74;
const ROW_MAX = 132;
const ROW_GAP = 12;

/**
 * Cartões lens: one row per card with its whole cycle — purchases riding on
 * the invoice as it grows, the closing day, the wait until the due date and
 * the payment itself. The day right after closing is flagged as the best day
 * to buy (longest time until the money leaves the account).
 */
@Component({
  selector: 'app-cartoes-chart',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TimelineOverlayComponent],
  templateUrl: './cartoes-chart.component.html',
  styleUrls: ['./timeline-chart.css', './cartoes-chart.component.css'],
})
export class CartoesChartComponent {
  readonly days = input.required<CashTimelineDay[]>();
  readonly lanes = input.required<CardLane[]>();
  readonly categoryLabel = input.required<(category: string) => string>();
  readonly rangeKey = input.required<string>();
  readonly selectedDay = input.required<number>();
  readonly hoveredDay = input<number | null>(null);

  readonly daySelect = output<number>();
  readonly dayHover = output<number | null>();

  private readonly size = stageSize();
  readonly fmtBRL = fmtBRL;
  readonly fmtBRLshort = fmtBRLshort;
  readonly ddmm = ddmm;

  readonly frame = computed<Frame>(() => {
    const { width, height } = this.size();
    return makeFrame(width, height, this.days().length, PAD);
  });
  readonly frameDays = computed<FrameDay[]>(() => this.days());

  readonly minHeight = computed(() => PAD.top + Math.max(1, this.lanes().length) * (ROW_MIN + ROW_GAP) + 40);

  readonly rows = computed(() => {
    const g = this.frame();
    const lanes = this.lanes();
    const days = this.days();
    if (!g.width || !lanes.length) return [];
    const count = lanes.length;
    const rowH = Math.max(ROW_MIN, Math.min(ROW_MAX, (g.bottom - g.top - ROW_GAP * (count - 1)) / count));
    const maxInvoice = Math.max(1, ...lanes.flatMap((lane) => [...lane.invoice, ...lane.dues.map((d) => d.amount)]));
    const maxPurchase = Math.max(1, ...lanes.flatMap((lane) => lane.purchases.map((p) => p.amount)));
    const rMax = Math.max(4, Math.min(9, g.colW * 0.32));
    const first = days[0]?.date ?? '';

    return lanes.map((lane, i) => {
      const top = g.top + i * (rowH + ROW_GAP);
      const bottom = top + rowH;
      const areaTop = top + 26;
      const areaBottom = bottom - 16;
      const y = (value: number) => areaBottom - (value / maxInvoice) * (areaBottom - areaTop);

      // Open-invoice step area (resets the day after each closing).
      let d = `M ${g.left} ${y(lane.invoice[0] ?? 0)}`;
      lane.invoice.forEach((value, index) => {
        const x0 = g.left + index * g.colW;
        d += ` V ${y(value)} H ${x0 + g.colW}`;
      });
      const area = `${d} V ${areaBottom} H ${g.left} Z`;

      // Purchases: one dot per day, sitting on the invoice line it pushed up.
      const byDay = new Map<number, { amount: number; count: number; pending: boolean; third: boolean }>();
      for (const p of lane.purchases) {
        const cur = byDay.get(p.index) ?? { amount: 0, count: 0, pending: true, third: true };
        cur.amount += p.amount;
        cur.count += 1;
        cur.pending &&= p.pending;
        cur.third &&= p.thirdParty;
        byDay.set(p.index, cur);
      }
      const dots = [...byDay.entries()].map(([index, info]) => ({
        index,
        ...info,
        x: g.cx(index),
        y: y(lane.invoice[index - 1] ?? 0),
        r: Math.max(3, Math.sqrt(info.amount / maxPurchase) * rMax),
      }));

      // Waiting periods: from each closing to its due date.
      const waits = lane.dues.map((due) => {
        const closeIndex = daysBetween(first, due.closeDate) + 1;
        const x1 = closeIndex >= 1 ? g.left + closeIndex * g.colW : g.left;
        return { key: due.date, x: x1, w: Math.max(0, g.cx(due.index) - x1) };
      });
      for (const close of lane.closes) {
        if (lane.dues.some((due) => due.closeDate === close.date)) continue;
        const x1 = g.left + close.index * g.colW;
        waits.push({ key: close.date, x: x1, w: Math.max(0, g.right - x1) });
      }

      return {
        lane,
        top,
        bottom,
        areaTop,
        areaBottom,
        area,
        line: d,
        mid: (top + bottom) / 2,
        color: lane.card.color,
        dots,
        waits,
        closes: lane.closes.map((close) => ({ ...close, x: g.left + close.index * g.colW - g.colW / 2 })),
        dues: lane.dues.map((due) => ({ ...due, x: g.cx(due.index), labelLeft: g.cx(due.index) > g.right - 90 })),
        best: lane.bestDays.map((index) => ({ index, x: g.cx(index) })),
        cycle: `fecha ${lane.card.closeDay} · vence ${lane.card.invoiceDue}`,
      };
    });
  });

  readonly tooltip = computed(() => {
    const hovered = this.hoveredDay();
    const day = hovered === null ? null : this.days()[hovered - 1];
    if (!day) return null;
    const cards = this.lanes()
      .map((lane) => {
        const purchases = lane.purchases.filter((p) => p.index === day.day);
        return {
          id: lane.card.id,
          name: lane.card.name,
          color: lane.card.color,
          amount: purchases.reduce((sum, p) => sum + p.amount, 0),
          count: purchases.length,
          closes: lane.closes.some((c) => c.index === day.day),
          due: lane.dues.find((d) => d.index === day.day) ?? null,
          best: lane.bestDays.includes(day.day),
          open: lane.invoice[day.day - 1] ?? 0,
        };
      })
      .filter((card) => card.count || card.closes || card.due || card.best);
    return { ...tipPlacement(this.frame(), day.day, 250), label: longDayLabel(day.date), isToday: day.isToday, cards };
  });

  readonly ariaLabel = (frameDay: FrameDay): string => {
    const parts = [ddmm(frameDay.date)];
    for (const lane of this.lanes()) {
      const amount = lane.purchases.filter((p) => p.index === frameDay.day).reduce((s, p) => s + p.amount, 0);
      if (amount) parts.push(`${lane.card.name}: compras ${fmtBRL(amount)}`);
      if (lane.closes.some((c) => c.index === frameDay.day)) parts.push(`${lane.card.name} fecha`);
      const due = lane.dues.find((d) => d.index === frameDay.day);
      if (due) parts.push(`${lane.card.name} vence ${fmtBRL(due.amount)}`);
    }
    return parts.join(', ');
  };
}
