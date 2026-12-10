import { Component, ElementRef, afterRenderEffect, inject, viewChild, ChangeDetectionStrategy } from '@angular/core';
import { ConfirmService } from '../../services/confirm.service';

@Component({
  selector: 'app-confirm-host',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <dialog
      #modal
      class="modal-panel modal-panel--sm confirm-dialog"
      closedby="any"
      role="alertdialog"
      aria-labelledby="confirm-title"
      aria-describedby="confirm-message"
      (cancel)="cancel($event)"
    >
      @if (confirm.state(); as dialog) {
        <div class="confirm-body">
          <div class="confirm-icon" aria-hidden="true" [class.confirm-icon--danger]="dialog.tone === 'danger'">
            {{ dialog.tone === 'danger' ? '!' : '?' }}
          </div>
          <div class="confirm-copy">
            <div class="confirm-title" id="confirm-title">{{ dialog.title }}</div>
            <div class="confirm-message" id="confirm-message">{{ dialog.message }}</div>
          </div>
        </div>
        <div class="confirm-footer">
          <button type="button" class="gf-btn gf-btn--ghost" autofocus (click)="confirm.cancel()">
            {{ dialog.cancelLabel }}
          </button>
          <button
            type="button"
            class="gf-btn"
            [class.gf-btn--danger]="dialog.tone === 'danger'"
            [class.gf-btn--primary]="dialog.tone !== 'danger'"
            (click)="confirm.confirm()"
          >
            {{ dialog.confirmLabel }}
          </button>
        </div>
      }
    </dialog>
  `,
})
export class ConfirmHostComponent {
  readonly confirm = inject(ConfirmService);
  private readonly modal = viewChild.required<ElementRef<HTMLDialogElement>>('modal');

  constructor() {
    afterRenderEffect({
      write: () => {
        const modal = this.modal().nativeElement;
        const dialog = this.confirm.state();
        if (dialog && !modal.open) modal.showModal();
        if (!dialog && modal.open) modal.close();
      },
    });
  }

  cancel(event: Event): void {
    event.preventDefault();
    this.confirm.cancel();
  }
}
