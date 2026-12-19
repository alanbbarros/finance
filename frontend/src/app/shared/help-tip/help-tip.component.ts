import { Component, ElementRef, HostListener, input, signal, viewChild, ChangeDetectionStrategy } from '@angular/core';

type TipPlacement = 'top' | 'bottom';

let helpTipSeq = 0;

/**
 * Discreet "?" help icon that reveals a styled tooltip on hover, keyboard focus
 * or tap. Content comes from the `text` input or from projected content, so it
 * can hold rich markup. The bubble is rendered with `position: fixed` and
 * measured on open, which keeps it from being clipped by scrollable modals.
 */
@Component({
  selector: 'app-help-tip',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <span class="gf-help-wrap">
      <button
        #trigger
        type="button"
        class="gf-help"
        [attr.aria-label]="label()"
        [attr.aria-describedby]="tipId"
        [attr.aria-expanded]="open()"
        (mouseenter)="show()"
        (mouseleave)="hide()"
        (focus)="show()"
        (blur)="hide()"
        (click)="toggle()"
      >
        ?
      </button>

      <span
        #tip
        class="gf-tip"
        role="tooltip"
        [id]="tipId"
        [style.visibility]="open() ? 'visible' : 'hidden'"
        [style.left.px]="pos().left"
        [style.top.px]="pos().top"
      >
        @if (text()) {
          {{ text() }}
        } @else {
          <ng-content />
        }
      </span>
      <span
        class="gf-tip-arrow"
        [style.visibility]="open() ? 'visible' : 'hidden'"
        [style.left.px]="pos().arrowLeft"
        [style.top.px]="pos().arrowTop"
      ></span>
    </span>
  `,
})
export class HelpTipComponent {
  readonly text = input<string>('');
  readonly label = input<string>('Mais informações');
  readonly position = input<TipPlacement>('top');

  readonly open = signal(false);
  readonly pos = signal({ left: -9999, top: -9999, arrowLeft: -9999, arrowTop: -9999 });

  private readonly triggerRef = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
  private readonly tipRef = viewChild.required<ElementRef<HTMLElement>>('tip');
  readonly tipId = `gf-tip-${++helpTipSeq}`;

  show(): void {
    this.reposition();
    this.open.set(true);
  }

  hide(): void {
    this.open.set(false);
  }

  toggle(): void {
    if (this.open()) this.hide();
    else this.show();
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.open()) this.hide();
  }

  @HostListener('window:scroll')
  @HostListener('window:resize')
  onViewportChange(): void {
    if (this.open()) this.hide();
  }

  private reposition(): void {
    const btn = this.triggerRef().nativeElement.getBoundingClientRect();
    const tip = this.tipRef().nativeElement.getBoundingClientRect();
    const gap = 9;
    const margin = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let placement = this.position();
    if (placement === 'top' && btn.top - tip.height - gap < margin) placement = 'bottom';
    else if (placement === 'bottom' && btn.bottom + tip.height + gap > vh - margin) placement = 'top';

    const top = placement === 'top' ? btn.top - tip.height - gap : btn.bottom + gap;
    const centerX = btn.left + btn.width / 2;
    const left = Math.max(margin, Math.min(centerX - tip.width / 2, vw - tip.width - margin));
    const arrowTop = placement === 'top' ? btn.top - gap - 3 : btn.bottom + gap - 5;

    this.pos.set({ left, top, arrowLeft: centerX - 4, arrowTop });
  }
}
