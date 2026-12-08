import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, input, output } from '@angular/core';
import { AXIS_H, Frame, FrameDay } from './timeline-frame';

const WEEKDAY = new Intl.DateTimeFormat('pt-BR', { weekday: 'short' });
const MONTH = new Intl.DateTimeFormat('pt-BR', { month: 'long' });

interface AxisLabel {
  day: number;
  x: number;
  dd: string;
  mm: string;
  weekday: string;
  full: boolean;
  show: boolean;
  weekend: boolean;
  isToday: boolean;
  selected: boolean;
}

/**
 * Everything every lens shares on top of its SVG: the dd/mm date axis, month
 * dividers, the "Hoje" marker, the gliding selection/hover bands and the
 * keyboard-accessible hit targets for each day.
 */
@Component({
  selector: 'app-timeline-overlay',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './timeline-overlay.component.html',
  styleUrl: './timeline-overlay.component.css',
})
export class TimelineOverlayComponent {
  readonly frame = input.required<Frame>();
  readonly days = input.required<FrameDay[]>();
  readonly selectedDay = input.required<number>();
  readonly hoveredDay = input<number | null>(null);
  readonly ariaLabel = input<(day: FrameDay) => string>((day) => day.date);

  readonly daySelect = output<number>();
  readonly dayHover = output<number | null>();

  private readonly host = inject(ElementRef<HTMLElement>);
  readonly axisH = AXIS_H;

  readonly bandTop = computed(() => this.frame().top - 8);
  readonly bandHeight = computed(() => this.frame().bottom - this.bandTop() + AXIS_H - 2);

  readonly todayX = computed(() => {
    const today = this.days().find((day) => day.isToday);
    return today ? this.frame().cx(today.day) : null;
  });

  /** Month boundaries inside the range (only a rolling window crosses one). */
  readonly months = computed(() => {
    const g = this.frame();
    const todayX = this.todayX();
    return this.days()
      .filter((day) => day.day > 1 && day.date.endsWith('-01'))
      .map((day) => {
        const x = g.left + (day.day - 1) * g.colW;
        // Keep the month name clear of the "Hoje" pill when today sits right before it.
        const shift = todayX !== null && x >= todayX && x - todayX < 34 ? 34 - (x - todayX) : 0;
        return { day: day.day, x, shift, label: MONTH.format(new Date(day.date + 'T12:00:00')) };
      });
  });

  readonly labels = computed<AxisLabel[]>(() => {
    const g = this.frame();
    const selected = this.selectedDay();
    const roomy = g.colW >= 38;
    const every = g.colW >= 17 ? 1 : g.colW >= 11 ? 2 : g.colW >= 7 ? 5 : 7;
    const labels = this.days().map((day) => {
      const dom = Number(day.date.slice(8, 10));
      const date = new Date(day.date + 'T12:00:00');
      const weekday = date.getDay();
      const important = day.day === selected || day.isToday;
      const anchor = day.day === 1 || dom === 1;
      return {
        day: day.day,
        x: g.cx(day.day),
        dd: day.date.slice(8, 10),
        mm: day.date.slice(5, 7),
        weekday: WEEKDAY.format(date).replace('.', ''),
        full: roomy || important || anchor,
        show: roomy || important || anchor || every === 1 || dom % every === 0,
        weekend: weekday === 0 || weekday === 6,
        isToday: day.isToday,
        selected: day.day === selected,
        priority: day.day === selected ? 5 : day.isToday ? 4 : anchor ? 3 : weekday === 1 ? 2 : 1,
      };
    });
    if (roomy) return labels;

    // Tight columns: place labels by priority and drop whatever would collide.
    const placed: [number, number][] = [];
    const order = [...labels].filter((label) => label.show).sort((a, b) => b.priority - a.priority || a.day - b.day);
    const fits = (x: number, width: number) => {
      const from = x - width / 2 - 1,
        to = x + width / 2 + 1;
      return placed.some(([a, b]) => from < b && to > a) ? null : ([from, to] as [number, number]);
    };
    for (const label of order) {
      let box = fits(label.x, label.full ? 34 : 15);
      // A month anchor that doesn't fit as dd/mm may still fit as plain dd.
      if (!box && label.full && label.priority < 4) {
        box = fits(label.x, 15);
        if (box) label.full = false;
      }
      if (!box) {
        label.show = false;
        continue;
      }
      placed.push(box);
    }
    return labels;
  });

  readonly showWeekday = computed(() => this.frame().colW >= 44);

  onKey(event: KeyboardEvent): void {
    const last = this.days().length;
    const current = this.selectedDay();
    const next =
      event.key === 'ArrowLeft'
        ? current - 1
        : event.key === 'ArrowRight'
          ? current + 1
          : event.key === 'Home'
            ? 1
            : event.key === 'End'
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    const day = Math.min(last, Math.max(1, next));
    this.daySelect.emit(day);
    const buttons = this.host.nativeElement.querySelectorAll('.tl-hit') as NodeListOf<HTMLButtonElement>;
    buttons[day - 1]?.focus();
  }
}
