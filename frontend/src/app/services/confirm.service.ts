import { Injectable, signal } from '@angular/core';

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'default' | 'danger';
}

interface ConfirmState extends Required<ConfirmOptions> {
  resolve: (value: boolean) => void;
}

/**
 * Branded confirmation dialog. Replaces the native `confirm()` for every
 * destructive action so the whole experience stays inside the app's look.
 *
 *   if (await confirm.ask({ title, message, tone: 'danger' })) { ... }
 */
@Injectable({ providedIn: 'root' })
export class ConfirmService {
  private readonly _state = signal<ConfirmState | null>(null);
  readonly state = this._state.asReadonly();

  ask(options: ConfirmOptions): Promise<boolean> {
    // Only one dialog at a time — dismiss a stale one as cancelled.
    this._state()?.resolve(false);

    return new Promise<boolean>((resolve) => {
      this._state.set({
        title: options.title,
        message: options.message,
        confirmLabel: options.confirmLabel ?? 'Confirmar',
        cancelLabel: options.cancelLabel ?? 'Cancelar',
        tone: options.tone ?? 'default',
        resolve,
      });
    });
  }

  confirm(): void {
    this.settle(true);
  }

  cancel(): void {
    this.settle(false);
  }

  private settle(value: boolean): void {
    const current = this._state();
    if (!current) return;
    this._state.set(null);
    current.resolve(value);
  }
}
