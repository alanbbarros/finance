import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { CashTimelineDay, FlowKind, flowKind } from '../../../data/cash-timeline';
import { CardPurchase, invoiceId } from '../../../data/timeline-lenses';
import { fmtBRL, fmtBRLshort } from '../../../data/finance.data';
import { Frame, FrameDay, ddmm, longDayLabel, makeFrame, stageSize, tipPlacement, valueScale } from './timeline-frame';
import { TimelineOverlayComponent } from './timeline-overlay.component';

const PAD = { left: 74, right: 18, top: 34 };
const CARD_LANE = 46;
const WEEKDAY = new Intl.DateTimeFormat('pt-BR', { weekday: 'short' });

interface Segment {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  kind: FlowKind;
  pending: boolean;
}

interface CardDot {
  key: string;
  cardId: string;
  cardName: string;
  color: string;
  amount: number;
  count: number;
  pending: boolean;
  thirdParty: boolean;
  dueDates: string[];
  x: number;
  y: number;
  r: number;
}

/**
 * Caixa lens: the account balance (realized and projected), what entered and
 * left the account each day and — in its own lane — card purchases on the day
 * they were made. Purchases never move the balance: hovering one draws the
 * path to the invoice that will actually take the money out.
 */
@Component({
  selector: 'app-caixa-chart',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TimelineOverlayComponent],
  templateUrl: './caixa-chart.component.html',
  styleUrls: ['./timeline-chart.css', './caixa-chart.component.css'],
})
export class CaixaChartComponent {
  readonly days = input.required<CashTimelineDay[]>();
  readonly openingBalance = input<number | null>(null);
  readonly purchases = input<CardPurchase[]>([]);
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

  /** Vertical split: balance · card purchases (when there are any) · inflows/outflows. */
  readonly lanes = computed(() => {
    const g = this.frame();
    const hasCards = this.purchases().length > 0;
    const cardH = hasCards ? CARD_LANE : 0;
    const gapA = 30;
    const gapB = hasCards ? 24 : 0;
    const avail = Math.max(0, g.bottom - g.top - gapA - gapB - cardH);
    const balanceTop = g.top;
    const balanceBottom = balanceTop + avail * 0.54;
    const cardTop = balanceBottom + gapA;
    const cardBottom = cardTop + cardH;
    const flowTop = hasCards ? cardBottom + gapB : cardTop;
    return {
      balanceTop,
      balanceBottom,
      hasCards,
      cardTop,
      cardBottom,
      cardMid: (cardTop + cardBottom) / 2,
      flowTop,
      flowBottom: g.bottom - 4,
    };
  });

  /** Balance lane: realized line, projected line, areas, ticks and the saldo-base marker. */
  readonly balance = computed(() => {
    const g = this.frame();
    const l = this.lanes();
    const days = this.days();
    const opening = this.openingBalance();
    const referenceDay = days.find((day) => day.isReference);
    const referenceStart =
      referenceDay && referenceDay.openingBalance !== null
        ? { x: g.cx(referenceDay.day) - g.colW / 2, v: referenceDay.openingBalance }
        : null;
    const periodStart = opening !== null ? { x: g.left, v: opening } : null;
    const values = days
      .flatMap((day) => [day.balance, day.balanceWithScheduled])
      .filter((value): value is number => value !== null);
    if (opening !== null) values.push(opening);
    if (referenceStart) values.push(referenceStart.v);
    if (!values.length || !g.width) return null;

    const scale = valueScale(values, l.balanceTop, l.balanceBottom);
    const y = scale.y;
    const today = days.find((day) => day.isToday);
    const firstPlanned = days.find((day) => day.isPlanned);
    const realized = days.filter((day) => !day.isPlanned && day.balance !== null);
    const planned = days.filter((day) => day.isPlanned && day.balanceWithScheduled !== null);

    const line = (
      start: { x: number; v: number } | null,
      points: { day: number; v: number }[],
      endX: number | null,
    ) => {
      const head = start ?? (points[0] ? { x: g.cx(points[0].day), v: points[0].v } : null);
      if (!head) return { d: '', area: '' };
      let d = `M ${head.x} ${y(head.v)}`;
      for (const point of points) d += ` H ${g.cx(point.day)} V ${y(point.v)}`;
      if (endX !== null) d += ` H ${endX}`;
      return { d, area: `${d} V ${l.balanceBottom} H ${head.x} Z` };
    };

    const realizedStart = realized.length ? (referenceStart ?? periodStart) : null;
    const actual = line(
      realizedStart,
      realized.map((day) => ({ day: day.day, v: day.balance as number })),
      firstPlanned ? null : g.right,
    );

    let plannedStart: { x: number; v: number } | null = null;
    const plannedPoints = planned.map((day) => ({ day: day.day, v: day.balanceWithScheduled as number }));
    if (today && today.balance !== null && today.balanceWithScheduled !== null) {
      plannedStart = { x: g.cx(today.day), v: today.balance };
      plannedPoints.unshift({ day: today.day, v: today.balanceWithScheduled });
    } else if (!realized.length) {
      plannedStart = referenceStart ?? periodStart;
    }
    const projected =
      planned.length || (today && today.balance !== today.balanceWithScheduled)
        ? line(plannedStart, plannedPoints, g.right)
        : { d: '', area: '' };

    const firstWithBalance = days.find((day) => day.balanceWithScheduled !== null) ?? null;
    const gapEnd = opening === null && firstWithBalance ? g.cx(firstWithBalance.day) - g.colW / 2 : null;

    return {
      ticks: scale.ticks,
      actual,
      projected,
      y,
      reference: referenceStart ? { x: referenceStart.x, y: y(referenceStart.v) } : null,
      noBalance:
        gapEnd !== null && gapEnd - g.left > 4 ? { x: g.left, w: gapEnd - g.left, label: gapEnd - g.left > 220 } : null,
    };
  });

  /** Flow lane: stacked inflow segments above the axis, outflows below. */
  readonly flows = computed(() => {
    const g = this.frame();
    const l = this.lanes();
    const days = this.days();
    let maxIn = 0,
      maxOut = 0;
    for (const day of days) {
      let income = 0,
        expense = 0;
      for (const event of day.events) {
        if (event.amount > 0) income += event.amount;
        else expense -= event.amount;
      }
      maxIn = Math.max(maxIn, income);
      maxOut = Math.max(maxOut, expense);
    }
    // The axis sits where the two sides balance, so a month with only inflows
    // (or only outflows) still uses most of the lane for its bars.
    const laneH = l.flowBottom - l.flowTop - 6;
    const share = maxIn + maxOut ? Math.min(0.78, Math.max(0.22, maxIn / (maxIn + maxOut))) : 0.5;
    const mid = l.flowTop + 3 + laneH * share;
    const scale =
      maxIn || maxOut
        ? Math.min(
            maxIn ? (mid - l.flowTop - 3) / maxIn : Infinity,
            maxOut ? (l.flowBottom - 3 - mid) / maxOut : Infinity,
          )
        : 0;
    const barW = Math.max(5, Math.min(30, g.colW * 0.5));
    const gap = 1.5;

    const columns = days.map((day) => {
      const ordered = [...day.events].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
      const segments: Segment[] = [];
      let up = 0,
        down = 0;
      for (const event of ordered) {
        const h = Math.max(2, Math.abs(event.amount) * scale);
        const x = g.cx(day.day) - barW / 2;
        const pending = event.status !== 'done';
        if (event.amount > 0) {
          segments.push({
            id: event.id,
            x,
            y: mid - up - h,
            w: barW,
            h: Math.max(1, h - gap),
            kind: flowKind(event),
            pending,
          });
          up += h;
        } else {
          segments.push({
            id: event.id,
            x,
            y: mid + down + gap,
            w: barW,
            h: Math.max(1, h - gap),
            kind: flowKind(event),
            pending,
          });
          down += h;
        }
      }
      return { day: day.day, segments };
    });

    return {
      mid,
      top: scale ? (mid - l.flowTop - 3) / scale : 0,
      bottom: scale ? (l.flowBottom - 3 - mid) / scale : 0,
      columns,
      radius: Math.min(3, barW / 4),
    };
  });

  /** Card lane: one dot per card and day, area proportional to what was spent. */
  readonly cardDots = computed(() => {
    const g = this.frame();
    const l = this.lanes();
    const byDay = new Map<number, Map<string, CardDot>>();
    let max = 0;
    for (const p of this.purchases()) {
      const dayMap = byDay.get(p.index) ?? new Map<string, CardDot>();
      const dot = dayMap.get(p.cardId) ?? {
        key: `${p.index}:${p.cardId}`,
        cardId: p.cardId,
        cardName: p.cardName,
        color: p.cardColor,
        amount: 0,
        count: 0,
        pending: true,
        thirdParty: true,
        dueDates: [],
        x: 0,
        y: 0,
        r: 0,
      };
      dot.amount += p.amount;
      dot.count += 1;
      dot.pending &&= p.pending;
      dot.thirdParty &&= p.thirdParty;
      if (!dot.dueDates.includes(p.dueDate)) dot.dueDates.push(p.dueDate);
      dayMap.set(p.cardId, dot);
      byDay.set(p.index, dayMap);
      max = Math.max(max, dot.amount);
    }
    const rMax = Math.max(4, Math.min(9, g.colW * 0.32));
    const columns: { day: number; dots: CardDot[] }[] = [];
    for (const [day, dayMap] of byDay) {
      const dots = [...dayMap.values()].sort((a, b) => b.amount - a.amount);
      dots.forEach((dot) => (dot.r = Math.max(3, Math.sqrt(dot.amount / (max || 1)) * rMax)));
      const step = Math.min(rMax * 2 + 2, (CARD_LANE - 10) / Math.max(1, dots.length - 1 || 1));
      dots.forEach((dot, i) => {
        dot.x = g.cx(day);
        dot.y = l.cardMid + (i - (dots.length - 1) / 2) * (dots.length > 1 ? step : 0);
      });
      columns.push({ day, dots });
    }
    return columns;
  });

  /** Day whose purchases are linked to their invoices (hovered first, then selected). */
  private readonly hotDay = computed(() => this.hoveredDay() ?? this.selectedDay());

  readonly links = computed(() => {
    const g = this.frame();
    const l = this.lanes();
    const days = this.days();
    const column = this.cardDots().find((col) => col.day === this.hotDay());
    if (!column || !g.width) return { paths: [], invoices: new Set<string>() };
    const first = days[0]?.date ?? '';
    const last = days[days.length - 1]?.date ?? '';
    const invoices = new Set<string>();
    const paths: { key: string; d: string; color: string; label: string; lx: number; ly: number; outside: boolean }[] =
      [];
    const seen = new Set<string>();
    const outsideDues: string[] = [];
    for (const dot of column.dots) {
      for (const purchase of this.purchases().filter((p) => p.index === column.day && p.cardId === dot.cardId)) {
        invoices.add(invoiceId(purchase.cardId, purchase.closeDate));
      }
      for (const due of dot.dueDates) {
        const key = `${dot.cardId}:${due}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const x1 = dot.x,
          y1 = dot.y + dot.r;
        if (due >= first && due <= last) {
          const dueIndex = days.findIndex((day) => day.date === due) + 1;
          const x2 = g.cx(dueIndex),
            y2 = this.flows().mid + 1;
          const bend = Math.max(18, (y2 - y1) * 0.7);
          paths.push({
            key,
            color: dot.color,
            outside: false,
            d: `M ${x1} ${y1} C ${x1} ${y1 + bend}, ${x2} ${y2 - bend}, ${x2} ${y2}`,
            label: `fatura ${ddmm(due)}`,
            lx: x2,
            ly: y2,
          });
        } else {
          // Invoice beyond the range: point to the right edge and say when it is due.
          const x2 = g.right;
          const first = !outsideDues.includes(due);
          if (first) outsideDues.push(due);
          const y2 = l.cardTop - 4 - outsideDues.indexOf(due) * 20;
          paths.push({
            key,
            color: dot.color,
            outside: true,
            d: x2 - x1 > 24 ? `M ${x1 + dot.r} ${dot.y} C ${x1 + 40} ${dot.y}, ${x2 - 40} ${y2}, ${x2} ${y2}` : '',
            label: first ? `fatura ${ddmm(due)} →` : '',
            lx: x2,
            ly: y2,
          });
        }
      }
    }
    return { paths, invoices };
  });

  readonly selection = computed(() => {
    const g = this.frame();
    const balance = this.balance();
    const day = this.days()[this.selectedDay() - 1];
    if (!day || !g.width) return null;
    const value = day.balanceWithScheduled;
    const x = g.cx(day.day);
    const y = balance && value !== null ? balance.y(value) : null;
    return {
      x,
      align: x > g.right - 70 ? '-100%' : x < g.left + 70 ? '0%' : '-50%',
      value,
      y,
      // Near the top the label would sit on the "Hoje" pill: drop it below the point.
      below: y !== null && y - 42 < g.top,
    };
  });

  readonly tooltip = computed(() => {
    const hovered = this.hoveredDay();
    const day = hovered === null ? null : this.days()[hovered - 1];
    if (!day) return null;
    let income = 0,
      expense = 0,
      incomeCount = 0,
      expenseCount = 0;
    for (const event of day.events) {
      if (event.amount > 0) {
        income += event.amount;
        incomeCount++;
      } else {
        expense += event.amount;
        expenseCount++;
      }
    }
    const cards = this.cardDots().find((col) => col.day === day.day)?.dots ?? [];
    return {
      ...tipPlacement(this.frame(), day.day),
      label: longDayLabel(day.date),
      income,
      expense,
      incomeCount,
      expenseCount,
      cards,
      balance: day.balanceWithScheduled,
      planned: day.isPlanned,
      isToday: day.isToday,
      empty: !day.events.length && !cards.length,
    };
  });

  readonly ariaLabel = (frameDay: FrameDay): string => {
    const day = this.days()[frameDay.day - 1];
    const date = new Date(day.date + 'T12:00:00');
    const parts = [`${WEEKDAY.format(date).replace('.', '')}, ${ddmm(day.date)}`];
    const income = day.events.filter((event) => event.amount > 0).reduce((sum, event) => sum + event.amount, 0);
    const expense = day.events.filter((event) => event.amount < 0).reduce((sum, event) => sum + event.amount, 0);
    const card = this.purchases()
      .filter((p) => p.index === day.day)
      .reduce((sum, p) => sum + p.amount, 0);
    if (income) parts.push(`entradas ${fmtBRL(income)}`);
    if (expense) parts.push(`saídas ${fmtBRL(expense)}`);
    if (card) parts.push(`compras no cartão ${fmtBRL(card)}`);
    if (!day.events.length && !card) parts.push('sem movimentações');
    if (day.balanceWithScheduled !== null) parts.push(`saldo ${fmtBRL(day.balanceWithScheduled)}`);
    return parts.join(', ');
  };

  dueList(dot: CardDot): string {
    return dot.dueDates.map(ddmm).join(', ');
  }
}
