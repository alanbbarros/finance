import { DestroyRef, Directive, ElementRef, effect, inject, input } from '@angular/core';
import { fmtBRL } from '../../data/finance.data';

const REDUCED_MOTION = typeof matchMedia === 'function'
  && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Renders a BRL amount that glides from its previous value to the new one,
 * so totals feel continuous when the month or the selected day changes.
 *
 *   <strong [gfCountUp]="balance" [gfCountUpSign]="true"></strong>
 */
@Directive({
  selector: '[gfCountUp]',
  standalone: true,
})
export class CountUpDirective {
  readonly gfCountUp = input.required<number | null>();
  readonly gfCountUpSign = input(false);
  readonly gfCountUpDuration = input(620);

  private readonly host = inject(ElementRef<HTMLElement>);
  private current: number | null = null;
  private frame = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => cancelAnimationFrame(this.frame));
    effect(() => this.animateTo(this.gfCountUp()));
  }

  private animateTo(target: number | null): void {
    cancelAnimationFrame(this.frame);
    const from = this.current;
    this.current = target;
    if (target === null) return this.paint(null);
    if (from === null || REDUCED_MOTION || from === target) return this.paint(target);

    const duration = this.gfCountUpDuration();
    const startedAt = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      this.paint(progress === 1 ? target : from + (target - from) * eased);
      if (progress < 1) this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

  private paint(value: number | null): void {
    this.host.nativeElement.textContent = value === null
      ? '—'
      : fmtBRL(Math.round(value * 100) / 100, { sign: this.gfCountUpSign() });
  }
}
