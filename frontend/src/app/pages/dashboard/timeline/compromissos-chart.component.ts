import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { CashTimelineDay, daysBetween } from '../../../data/cash-timeline';
import { Commitment, CommitmentKind } from '../../../data/timeline-lenses';
import { fmtBRL, fmtBRLshort } from '../../../data/finance.data';
import { Frame, FrameDay, ddmm, longDayLabel, makeFrame, stageSize, tipPlacement, valueScale } from './timeline-frame';
import { TimelineOverlayComponent } from './timeline-overlay.component';

const PAD = { left: 168, right: 22, top: 34 };
const STRIP = 54;
const ROW_MIN = 30;
const ROW_MAX = 46;

const KIND_ORDER: CommitmentKind[] = ['income', 'invoice', 'fixed', 'debt', 'settlement', 'scheduled'];

const STATUS_LABEL: Record<Commitment['status'], string> = {
  paid: 'pago',
  pending: 'a pagar',
  late: 'em atraso',
  projected: 'previsto',
  info: 'fora da conta',
};

interface Row {
  key: string;
  label: string;
  kind: CommitmentKind;
  color: string | null;
  y: number;
  total: number;
  items: PlacedItem[];
}

type LabelSide = 'right' | 'left' | 'above' | 'none';
type PlacedItem = Commitment & { index: number; x: number; label: string; labelSide: LabelSide };

/**
 * Compromissos lens: an agenda — one row per bill, income or instalment — with
 * a marker on each due date showing its situation, and the projected balance
 * on top so the "valley" before payday is visible.
 */
@Component({
  selector: 'app-compromissos-chart',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TimelineOverlayComponent],
  templateUrl: './compromissos-chart.component.html',
  styleUrls: ['./timeline-chart.css', './compromissos-chart.component.css'],
})
export class CompromissosChartComponent {
  readonly days = input.required<CashTimelineDay[]>();
  readonly items = input.required<Commitment[]>();
  readonly rangeStart = input.required<string>();
  readonly today = input.required<string>();
  readonly rangeKey = input.required<string>();
  readonly selectedDay = input.required<number>();
  readonly hoveredDay = input<number | null>(null);

  readonly daySelect = output<number>();
  readonly dayHover = output<number | null>();

  private readonly size = stageSize();
  readonly fmtBRL = fmtBRL;
  readonly fmtBRLshort = fmtBRLshort;
  readonly statusLabel = STATUS_LABEL;

  readonly frame = computed<Frame>(() => {
    const { width, height } = this.size();
    return makeFrame(width, height, this.days().length, PAD);
  });
  readonly frameDays = computed<FrameDay[]>(() => this.days());

  private readonly groups = computed(() => {
    const map = new Map<
      string,
      { key: string; label: string; kind: CommitmentKind; color: string | null; items: Commitment[] }
    >();
    for (const item of this.items()) {
      const group = map.get(item.group) ?? {
        key: item.group,
        label: item.groupLabel,
        kind: item.kind,
        color: item.color,
        items: [],
      };
      group.items.push(item);
      map.set(item.group, group);
    }
    return [...map.values()].sort(
      (a, b) =>
        KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.items[0].date.localeCompare(b.items[0].date),
    );
  });

  /** Minimum stage height so every row stays readable. */
  readonly minHeight = computed(() => PAD.top + STRIP + 28 + Math.max(3, this.groups().length) * ROW_MIN + 40);

  readonly layout = computed(() => {
    const g = this.frame();
    const stripTop = g.top;
    const stripBottom = stripTop + STRIP;
    const rowsTop = stripBottom + 26;
    const count = Math.max(1, this.groups().length);
    const rowH = Math.max(ROW_MIN, Math.min(ROW_MAX, (g.bottom - rowsTop - 4) / count));
    return { stripTop, stripBottom, rowsTop, rowH, rowsBottom: rowsTop + rowH * this.groups().length };
  });

  readonly rows = computed<Row[]>(() => {
    const g = this.frame();
    const { rowsTop, rowH } = this.layout();
    const start = this.rangeStart();
    return this.groups().map((group, i) => ({
      key: group.key,
      label: group.label.length > 22 ? group.label.slice(0, 21) + '…' : group.label,
      kind: group.kind,
      color: group.color,
      y: rowsTop + rowH * (i + 0.5),
      total: group.items.reduce((sum, item) => sum + item.amount, 0),
      items: this.placeLabels(
        group.items.map((item) => {
          const index = daysBetween(start, item.date) + 1;
          return { ...item, index, x: g.cx(index), label: fmtBRLshort(item.amount), labelSide: 'right' as LabelSide };
        }),
        g,
      ),
    }));
  });

  /** Projected balance strip (thin), red where it dips below zero. */
  readonly strip = computed(() => {
    const g = this.frame();
    const { stripTop, stripBottom } = this.layout();
    const points = this.days()
      .filter((day) => day.balanceWithScheduled !== null)
      .map((day) => ({ day: day.day, v: day.balanceWithScheduled as number }));
    if (!points.length || !g.width) return null;
    const scale = valueScale(points.map((p) => p.v).concat(0), stripTop + 4, stripBottom - 2, { ticks: 1 });
    let d = `M ${g.cx(points[0].day) - g.colW / 2} ${scale.y(points[0].v)}`;
    for (const p of points) d += ` H ${g.cx(p.day)} V ${scale.y(p.v)}`;
    d += ` H ${g.right}`;
    const min = points.reduce((lo, p) => (p.v < lo.v ? p : lo), points[0]);
    return {
      d,
      area: `${d} V ${scale.y(Math.max(scale.lo, 0))} H ${g.cx(points[0].day) - g.colW / 2} Z`,
      zero: scale.lo < 0 ? scale.y(0) : null,
      min: { x: g.cx(min.day), y: scale.y(min.v), v: min.v, align: g.cx(min.day) > g.right - 90 ? '-100%' : '-50%' },
    };
  });

  readonly tooltip = computed(() => {
    const hovered = this.hoveredDay();
    const day = hovered === null ? null : this.days()[hovered - 1];
    if (!day) return null;
    const items = this.items().filter((item) => item.date === day.date);
    return {
      ...tipPlacement(this.frame(), day.day),
      label: longDayLabel(day.date),
      isToday: day.isToday,
      countdown: this.countdown(daysBetween(this.today(), day.date)),
      items,
      balance: day.balanceWithScheduled,
    };
  });

  readonly ariaLabel = (frameDay: FrameDay): string => {
    const items = this.items().filter((item) => item.date === frameDay.date);
    if (!items.length) return `${ddmm(frameDay.date)}, sem compromissos`;
    return `${ddmm(frameDay.date)}, ${items.map((i) => `${i.label} ${fmtBRL(i.amount)} ${STATUS_LABEL[i.status]}`).join('; ')}`;
  };

  /**
   * Amount next to each marker, biggest amounts first: right if it fits, else
   * left, else it stays in the tooltip. Labels never cover another marker.
   */
  private placeLabels(items: PlacedItem[], g: Frame): PlacedItem[] {
    const boxes: [number, number][] = items.map((item) => [item.x - 9, item.x + 9]);
    const free = (a: number, b: number) =>
      a >= g.left - 14 && b <= g.right + 20 && !boxes.some(([x1, x2]) => a < x2 && b > x1);
    const above: [number, number][] = [];
    for (const item of [...items].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))) {
      const width = item.label.length * 6.4 + 4;
      const right: [number, number] = [item.x + 11, item.x + 11 + width];
      const left: [number, number] = [item.x - 11 - width, item.x - 11];
      const top: [number, number] = [item.x - width / 2, item.x + width / 2];
      if (free(...right)) {
        item.labelSide = 'right';
        boxes.push(right);
      } else if (free(...left)) {
        item.labelSide = 'left';
        boxes.push(left);
      } else if (!above.some(([a, b]) => top[0] < b + 4 && top[1] > a - 4)) {
        item.labelSide = 'above';
        above.push(top);
      } else item.labelSide = 'none';
    }
    return items;
  }

  countdown(days: number): string {
    if (days === 0) return 'hoje';
    if (days === 1) return 'amanhã';
    if (days === -1) return 'ontem';
    return days > 0 ? `em ${days} dias` : `há ${-days} dias`;
  }
}
