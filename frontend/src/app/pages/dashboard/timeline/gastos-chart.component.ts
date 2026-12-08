import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { CashTimelineDay } from '../../../data/cash-timeline';
import { SpendSeries } from '../../../data/timeline-lenses';
import { fmtBRL, fmtBRLshort } from '../../../data/finance.data';
import { Frame, FrameDay, ddmm, longDayLabel, makeFrame, stageSize, tipPlacement, valueScale } from './timeline-frame';
import { TimelineOverlayComponent } from './timeline-overlay.component';

const PAD = { left: 74, right: 18, top: 34 };
export const TONES = ['food', 'transport', 'home', 'health', 'leisure', 'card', 'debt', 'positive', 'misc'];

/**
 * Gastos lens: what was consumed each day — account and card alike — stacked
 * by category, with the running total of the period against the previous one.
 */
@Component({
  selector: 'app-gastos-chart',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TimelineOverlayComponent],
  templateUrl: './gastos-chart.component.html',
  styleUrls: ['./timeline-chart.css', './gastos-chart.component.css'],
})
export class GastosChartComponent {
  readonly days = input.required<CashTimelineDay[]>();
  readonly series = input.required<SpendSeries>();
  readonly previous = input.required<SpendSeries>();
  readonly previousLabel = input('mês anterior');
  readonly categoryLabel = input.required<(category: string) => string>();
  readonly categoryTone = input.required<(category: string) => string>();
  readonly rangeKey = input.required<string>();
  readonly selectedDay = input.required<number>();
  readonly hoveredDay = input<number | null>(null);

  readonly daySelect = output<number>();
  readonly dayHover = output<number | null>();

  private readonly size = stageSize();
  readonly fmtBRL = fmtBRL;
  readonly fmtBRLshort = fmtBRLshort;
  readonly tones = TONES;

  readonly frame = computed<Frame>(() => {
    const { width, height } = this.size();
    return makeFrame(width, height, this.days().length, PAD);
  });
  readonly frameDays = computed<FrameDay[]>(() => this.days());

  private readonly todayIndex = computed(() => {
    const days = this.days();
    const index = days.findIndex((day) => day.isToday);
    if (index >= 0) return index + 1;
    return days[0]?.isPlanned ? 0 : days.length;
  });

  readonly lanes = computed(() => {
    const g = this.frame();
    const avail = Math.max(0, g.bottom - g.top - 30);
    const cumTop = g.top;
    const cumBottom = cumTop + avail * 0.46;
    const barTop = cumBottom + 30;
    return { cumTop, cumBottom, barTop, barBottom: g.bottom - 4 };
  });

  /** Running total of the period (solid until today, dashed after) and the previous period as a ghost. */
  readonly cumulative = computed(() => {
    const g = this.frame();
    const l = this.lanes();
    const days = this.series().days;
    const prev = this.previous().days;
    if (!g.width || !days.length) return null;
    const values = [
      0,
      ...days.map((day) => day.cumulative),
      ...prev.slice(0, days.length).map((day) => day.cumulative),
    ];
    const scale = valueScale(values, l.cumTop, l.cumBottom, { zeroBased: true });
    const y = scale.y;
    const cut = this.todayIndex();

    const step = (points: { day: number; v: number }[], startX: number) => {
      if (!points.length) return '';
      let d = `M ${startX} ${y(0)}`;
      let last = 0;
      for (const point of points) {
        if (point.v !== last) d += ` H ${g.cx(point.day)} V ${y(point.v)}`;
        last = point.v;
      }
      return d;
    };

    const all = days.map((day) => ({ day: day.index, v: day.cumulative }));
    const realized = all.slice(0, cut);
    const actualD = realized.length ? step(realized, g.left) + ` H ${cut >= days.length ? g.right : g.cx(cut)}` : '';
    const actualArea = actualD ? `${actualD} V ${l.cumBottom} H ${g.left} Z` : '';
    let plannedD = '';
    if (cut < days.length) {
      const startV = cut ? all[cut - 1].v : 0;
      const startX = cut ? g.cx(cut) : g.left;
      plannedD = `M ${startX} ${y(startV)}`;
      let last = startV;
      for (const point of all.slice(cut)) {
        if (point.v !== last) plannedD += ` H ${g.cx(point.day)} V ${y(point.v)}`;
        last = point.v;
      }
      plannedD += ` H ${g.right}`;
    }

    const ghostPoints = prev.slice(0, days.length).map((day, i) => ({ day: i + 1, v: day.cumulative }));
    const ghostD = ghostPoints.some((p) => p.v) ? step(ghostPoints, g.left) + ` H ${g.right}` : '';
    const ghostEnd = ghostPoints[ghostPoints.length - 1]?.v ?? 0;

    return {
      y,
      ticks: scale.ticks,
      actualD,
      actualArea,
      plannedD,
      ghostD,
      ghostLabel: ghostD ? { x: g.right, y: y(ghostEnd), value: ghostEnd } : null,
    };
  });

  readonly bars = computed(() => {
    const g = this.frame();
    const l = this.lanes();
    const days = this.series().days;
    const max = Math.max(0, ...days.map((day) => day.total));
    const scale = max ? (l.barBottom - l.barTop - 6) / max : 0;
    const barW = Math.max(5, Math.min(30, g.colW * 0.5));
    const tone = this.categoryTone();
    const columns = days.map((day) => {
      let up = 0;
      const segments = day.segments.map((segment, i) => {
        const h = Math.max(2, segment.amount * scale);
        const rect = {
          key: `${segment.category}|${segment.pending}|${i}`,
          x: g.cx(day.index) - barW / 2,
          y: l.barBottom - up - h,
          w: barW,
          h: Math.max(1, h - 1.5),
          tone: tone(segment.category),
          pending: segment.pending,
        };
        up += h;
        return rect;
      });
      return { day: day.index, segments };
    });
    const average = this.series().dailyAverage;
    return {
      columns,
      top: max,
      radius: Math.min(3, barW / 4),
      average: average && scale ? { y: l.barBottom - average * scale, value: average } : null,
    };
  });

  readonly selection = computed(() => {
    const g = this.frame();
    const cum = this.cumulative();
    const day = this.series().days[this.selectedDay() - 1];
    if (!day || !cum || !g.width) return null;
    const x = g.cx(day.index);
    const y = cum.y(day.cumulative);
    return {
      x,
      value: day.cumulative,
      y,
      align: x > g.right - 70 ? '-100%' : x < g.left + 70 ? '0%' : '-50%',
      below: y - 42 < g.top,
    };
  });

  readonly tooltip = computed(() => {
    const hovered = this.hoveredDay();
    const day = hovered === null ? null : this.series().days[hovered - 1];
    const meta = hovered === null ? null : this.days()[hovered - 1];
    if (!day || !meta) return null;
    const byCategory = new Map<string, number>();
    for (const item of day.items) byCategory.set(item.category, (byCategory.get(item.category) ?? 0) + item.amount);
    const categories = [...byCategory.entries()].sort((a, b) => b[1] - a[1]);
    const prev = this.previous().days[hovered! - 1]?.cumulative ?? null;
    return {
      ...tipPlacement(this.frame(), day.index),
      label: longDayLabel(day.date),
      isToday: meta.isToday,
      planned: meta.isPlanned,
      total: day.total,
      count: day.items.length,
      categories: categories.slice(0, 4).map(([category, amount]) => ({
        category,
        amount,
        label: this.categoryLabel()(category),
        tone: this.categoryTone()(category),
      })),
      more: Math.max(0, categories.length - 4),
      cumulative: day.cumulative,
      prev,
    };
  });

  readonly ariaLabel = (frameDay: FrameDay): string => {
    const day = this.series().days[frameDay.day - 1];
    const parts = [`${ddmm(frameDay.date)}`];
    parts.push(
      day?.total
        ? `gasto ${fmtBRL(day.total)} em ${day.items.length} ${day.items.length === 1 ? 'compra' : 'compras'}`
        : 'sem gastos',
    );
    if (day) parts.push(`acumulado ${fmtBRL(day.cumulative)}`);
    return parts.join(', ');
  };
}
