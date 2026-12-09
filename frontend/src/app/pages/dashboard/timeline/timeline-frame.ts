import { DestroyRef, ElementRef, afterNextRender, inject, signal } from '@angular/core';

/** What the shared frame needs to know about each column of the timeline. */
export interface FrameDay {
  /** 1-based position inside the range. */
  day: number;
  date: string;
  isToday: boolean;
  isPlanned: boolean;
}

export interface Frame {
  width: number;
  height: number;
  n: number;
  left: number;
  right: number;
  colW: number;
  /** Top of the plot area (below the "Hoje" pill). */
  top: number;
  /** Bottom of the plot area (above the date axis). */
  bottom: number;
  cx: (day: number) => number;
}

export const AXIS_H = 34;

export function makeFrame(
  width: number,
  height: number,
  n: number,
  pad: { left: number; right: number; top: number },
): Frame {
  const plotW = Math.max(0, width - pad.left - pad.right);
  const colW = n ? plotW / n : 0;
  return {
    width,
    height,
    n,
    colW,
    left: pad.left,
    right: pad.left + plotW,
    top: pad.top,
    bottom: Math.max(pad.top, height - AXIS_H),
    cx: (day: number) => pad.left + (day - 0.5) * colW,
  };
}

/** Observes `.tl-stage` inside the host and exposes its size as a signal. */
export function stageSize(selector = '.tl-stage') {
  const host = inject(ElementRef<HTMLElement>);
  const destroyRef = inject(DestroyRef);
  const size = signal({ width: 0, height: 0 });
  afterNextRender(() => {
    const element = (host.nativeElement as HTMLElement).querySelector(selector);
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      const next = { width: Math.round(width), height: Math.round(height) };
      const prev = size();
      if (prev.width !== next.width || prev.height !== next.height) size.set(next);
    });
    observer.observe(element);
    destroyRef.onDestroy(() => observer.disconnect());
  });
  return size;
}

export function niceStep(raw: number): number {
  if (!(raw > 0)) return 1;
  const power = Math.pow(10, Math.floor(Math.log10(raw)));
  const unit = raw / power;
  return (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 2.5 ? 2.5 : unit <= 5 ? 5 : 10) * power;
}

/** Y scale for a value lane, with "nice" ticks and some headroom. */
export function valueScale(
  values: number[],
  top: number,
  bottom: number,
  opts: { zeroBased?: boolean; ticks?: number } = {},
) {
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  const span = hi - lo || Math.max(Math.abs(hi) * 0.25, 100);
  if (opts.zeroBased) {
    lo = Math.min(0, lo);
    hi += span * 0.14;
  } else {
    lo -= span * 0.18;
    hi += span * 0.22;
    if (lo > 0 && lo < span * 0.9) lo = 0;
  }
  const step = niceStep((hi - lo) / (opts.ticks ?? 3));
  const ticks: number[] = [];
  for (let tick = Math.ceil(lo / step) * step; tick <= hi + step * 1e-6; tick += step) ticks.push(tick);
  const y = (value: number) => bottom - ((value - lo) / (hi - lo || 1)) * (bottom - top);
  return { y, lo, hi, ticks: ticks.map((value) => ({ value, y: y(value), zero: Math.abs(value) < step / 1e6 })) };
}

/** Horizontal position for a floating tooltip next to a column, flipped near the right edge. */
export function tipPlacement(frame: Frame, day: number, width = 240): { x: number; flip: boolean } {
  const x = frame.cx(day);
  const flip = x + frame.colW / 2 + 12 + width > frame.width;
  return { x: flip ? x - frame.colW / 2 - 12 : x + frame.colW / 2 + 12, flip };
}

const LONG = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'short' });

export function longDayLabel(date: string): string {
  return LONG.format(new Date(date + 'T12:00:00')).replace('.', '');
}

export function ddmm(date: string): string {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}`;
}
