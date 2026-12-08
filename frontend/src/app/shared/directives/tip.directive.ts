import { Directive, ElementRef, HostListener, OnDestroy, Renderer2, inject, input } from '@angular/core';

type TipPlacement = 'top' | 'bottom';

/**
 * Lightweight styled tooltip for any element — the polished replacement for the
 * native `title=` attribute on icon buttons and chips. The bubble is appended to
 * <body> and positioned with `position: fixed`, so it never gets clipped.
 *
 *   <button [gfTip]="'Remover lançamento'">×</button>
 */
@Directive({
  selector: '[gfTip]',
  standalone: true,
})
export class TipDirective implements OnDestroy {
  readonly gfTip = input<string>('');
  readonly gfTipPos = input<TipPlacement>('top');

  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly renderer = inject(Renderer2);
  private bubble: HTMLElement | null = null;
  private arrow: HTMLElement | null = null;

  @HostListener('mouseenter')
  @HostListener('focus')
  show(): void {
    const text = this.gfTip().trim();
    if (!text || this.bubble) return;

    this.bubble = this.renderer.createElement('span');
    this.renderer.addClass(this.bubble, 'gf-tip');
    this.renderer.setAttribute(this.bubble, 'role', 'tooltip');
    this.renderer.appendChild(this.bubble, this.renderer.createText(text));

    this.arrow = this.renderer.createElement('span');
    this.renderer.addClass(this.arrow, 'gf-tip-arrow');

    this.renderer.appendChild(document.body, this.bubble);
    this.renderer.appendChild(document.body, this.arrow);
    this.position();
  }

  @HostListener('mouseleave')
  @HostListener('blur')
  @HostListener('click')
  @HostListener('document:keydown.escape')
  @HostListener('window:scroll')
  @HostListener('window:resize')
  hide(): void {
    if (this.bubble) {
      this.renderer.removeChild(document.body, this.bubble);
      this.bubble = null;
    }
    if (this.arrow) {
      this.renderer.removeChild(document.body, this.arrow);
      this.arrow = null;
    }
  }

  ngOnDestroy(): void {
    this.hide();
  }

  private position(): void {
    if (!this.bubble || !this.arrow) return;
    const btn = this.host.nativeElement.getBoundingClientRect();
    const tip = this.bubble.getBoundingClientRect();
    const gap = 9;
    const margin = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let placement = this.gfTipPos();
    if (placement === 'top' && btn.top - tip.height - gap < margin) placement = 'bottom';
    else if (placement === 'bottom' && btn.bottom + tip.height + gap > vh - margin) placement = 'top';

    const top = placement === 'top' ? btn.top - tip.height - gap : btn.bottom + gap;
    const centerX = btn.left + btn.width / 2;
    const left = Math.max(margin, Math.min(centerX - tip.width / 2, vw - tip.width - margin));
    const arrowTop = placement === 'top' ? btn.top - gap - 3 : btn.bottom + gap - 5;

    this.renderer.setStyle(this.bubble, 'left', `${left}px`);
    this.renderer.setStyle(this.bubble, 'top', `${top}px`);
    this.renderer.setStyle(this.arrow, 'left', `${centerX - 4}px`);
    this.renderer.setStyle(this.arrow, 'top', `${arrowTop}px`);
  }
}
