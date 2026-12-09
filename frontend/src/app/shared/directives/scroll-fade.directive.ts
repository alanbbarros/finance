import { DestroyRef, Directive, ElementRef, afterNextRender, inject, signal } from '@angular/core';

/**
 * Tracks whether a horizontally scrollable element has hidden content on either
 * side, so the template can fade the edges and show arrows only when needed.
 *
 *   <ol gfScrollFade #strip="gfScrollFade" [class.can-right]="strip.canRight()">
 */
@Directive({
  selector: '[gfScrollFade]',
  standalone: true,
  exportAs: 'gfScrollFade',
  host: { '(scroll)': 'update()' },
})
export class ScrollFadeDirective {
  private readonly host = inject(ElementRef<HTMLElement>);
  readonly canLeft = signal(false);
  readonly canRight = signal(false);

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const element = this.host.nativeElement as HTMLElement;
      const observer = new ResizeObserver(() => this.update());
      observer.observe(element);
      const mutations = new MutationObserver(() => this.update());
      mutations.observe(element, { childList: true });
      destroyRef.onDestroy(() => {
        observer.disconnect();
        mutations.disconnect();
      });
      this.update();
    });
  }

  update(): void {
    const element = this.host.nativeElement as HTMLElement;
    this.canLeft.set(element.scrollLeft > 2);
    this.canRight.set(element.scrollLeft + element.clientWidth < element.scrollWidth - 2);
  }

  page(direction: 1 | -1): void {
    const element = this.host.nativeElement as HTMLElement;
    element.scrollBy({ left: direction * element.clientWidth * 0.8, behavior: 'smooth' });
  }
}
