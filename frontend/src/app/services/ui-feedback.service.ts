import { Injectable, signal } from '@angular/core';
import { Observable, throwError } from 'rxjs';
import { catchError, finalize, tap } from 'rxjs/operators';

export type FeedbackKind = 'success' | 'error' | 'warning' | 'info';

export interface UiFeedbackMessage {
  id: number;
  kind: FeedbackKind;
  title: string;
  detail?: string;
  durationMs?: number;
  createdAt: number;
}

type UiFeedbackInput = Omit<UiFeedbackMessage, 'id' | 'createdAt'>;

interface TrackOptions<T> {
  loading?: string;
  success?: string | ((value: T) => string);
  error?: string | ((error: unknown) => string);
}

@Injectable({ providedIn: 'root' })
export class UiFeedbackService {
  private nextId = 1;
  private readonly timers = new Map<number, ReturnType<typeof setTimeout>>();
  private readonly _messages = signal<UiFeedbackMessage[]>([]);
  private readonly _pending = signal<Set<string>>(new Set());

  readonly messages = this._messages.asReadonly();
  readonly pending = this._pending.asReadonly();

  show(message: UiFeedbackInput): number {
    const durationMs = message.durationMs ?? this.defaultDuration(message.kind);
    const toast: UiFeedbackMessage = {
      ...message,
      durationMs,
      id: this.nextId++,
      createdAt: Date.now(),
    };

    this._messages.update((messages) => [toast, ...messages].slice(0, 5));

    if (durationMs > 0) {
      const timer = setTimeout(() => this.dismiss(toast.id), durationMs);
      this.timers.set(toast.id, timer);
    }

    return toast.id;
  }

  success(title: string, detail?: string): number {
    return this.show({ kind: 'success', title, detail });
  }

  error(title: string, detail?: string): number {
    return this.show({ kind: 'error', title, detail });
  }

  warning(title: string, detail?: string): number {
    return this.show({ kind: 'warning', title, detail });
  }

  info(title: string, detail?: string): number {
    return this.show({ kind: 'info', title, detail });
  }

  dismiss(id: number): void {
    const timer = this.timers.get(id);
    if (timer) clearTimeout(timer);
    this.timers.delete(id);
    this._messages.update((messages) => messages.filter((message) => message.id !== id));
  }

  start(key: string): void {
    this._pending.update((pending) => new Set(pending).add(key));
  }

  finish(key: string): void {
    this._pending.update((pending) => {
      const next = new Set(pending);
      next.delete(key);
      return next;
    });
  }

  isPending(key: string): boolean {
    return this._pending().has(key);
  }

  track<T>(key: string, source: Observable<T>, options: TrackOptions<T> = {}): Observable<T> {
    this.start(key);
    if (options.loading) this.info(options.loading);

    return source.pipe(
      tap((value) => {
        if (!options.success) return;
        const title = typeof options.success === 'function' ? options.success(value) : options.success;
        this.success(title);
      }),
      catchError((error) => {
        const detail = this.errorMessage(error);
        const title = options.error
          ? typeof options.error === 'function'
            ? options.error(error)
            : options.error
          : 'Não foi possível concluir a ação.';
        this.error(title, detail);
        return throwError(() => error);
      }),
      finalize(() => this.finish(key)),
    );
  }

  errorMessage(error: unknown): string {
    const err = error as {
      message?: string;
      status?: number;
      error?: string | { message?: string; errors?: Record<string, string> };
    };

    if (typeof err.error === 'string' && err.error.trim()) return err.error;
    if (err.error && typeof err.error === 'object') {
      if (err.error.message) return err.error.message;
      if (err.error.errors && Object.keys(err.error.errors).length > 0) {
        return Object.entries(err.error.errors)
          .map(([field, message]) => `${field}: ${message}`)
          .join('; ');
      }
    }
    if (err.message) return err.message;
    if (err.status) return `Erro HTTP ${err.status}.`;
    return 'Tente novamente em instantes.';
  }

  private defaultDuration(kind: FeedbackKind): number {
    if (kind === 'error') return 7000;
    if (kind === 'warning') return 5500;
    return 3600;
  }
}
