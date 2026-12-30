import { Injectable, signal } from '@angular/core';

/** Mesma largura do `@media (max-width: 720px)` em `src/mobile.css`. */
export const PHONE_QUERY = '(max-width: 720px)';

/**
 * Diz se a tela é de celular. Os componentes usam isto para trocar de layout
 * (e não só esconder com CSS), assim o celular não monta gráficos que não vê.
 */
@Injectable({ providedIn: 'root' })
export class ViewportService {
  readonly isPhone = signal(false);

  constructor() {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(PHONE_QUERY);
    this.isPhone.set(query.matches);
    query.addEventListener('change', (event) => this.isPhone.set(event.matches));
  }
}
