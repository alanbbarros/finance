import { Component, Signal, computed, inject, input, ChangeDetectionStrategy } from '@angular/core';
import { Router, NavigationEnd, RouterLink, RouterLinkActive } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map, startWith } from 'rxjs';
import { ThemeService } from '../../services/theme.service';
import { CalendarService } from '../../services/calendar.service';
import { AuthService } from '../../services/auth/auth.service';
import { UiFeedbackService } from '../../services/ui-feedback.service';

const PAGE_NAMES: Record<string, string> = {
  '': 'Visão geral',
  orcamento: 'Orçamento',
  lancamentos: 'Lançamentos',
  cartoes: 'Cartões',
  dividas: 'Dívidas',
  acerto: 'Acerto',
};

@Component({
  selector: 'app-topbar',
  standalone: true,
  imports: [RouterLink, RouterLinkActive],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <header class="cm-topbar">
      <div class="cm-topbar-left">
        <div class="cm-brand-mark">
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
            <circle cx="10" cy="10" r="8" stroke="currentColor" stroke-width="1.5" />
            <path d="M10 4V10L14 12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
          </svg>
        </div>
        <div class="cm-brand-stack">
          <span class="cm-brand-name">Finance</span>
          <span class="cm-crumb">
            <span>Finance</span>
            <span class="cm-crumb-sep">/</span>
            <span class="cm-crumb-active">{{ displayCrumb() }}</span>
          </span>
        </div>
      </div>

      <div class="cm-topbar-tabs">
        <button
          class="cm-tab"
          routerLink="/"
          routerLinkActive="cm-tab--active"
          [routerLinkActiveOptions]="{ exact: true }"
        >
          Visão
        </button>
        <button class="cm-tab" routerLink="/orcamento" routerLinkActive="cm-tab--active">Orçamento</button>
        <button class="cm-tab" routerLink="/lancamentos" routerLinkActive="cm-tab--active">Lançamentos</button>
        <button class="cm-tab" routerLink="/cartoes" routerLinkActive="cm-tab--active">Cartões</button>
        <button class="cm-tab" routerLink="/dividas" routerLinkActive="cm-tab--active">Dívidas</button>
        <button class="cm-tab" routerLink="/acerto" routerLinkActive="cm-tab--active">Acerto</button>
      </div>

      <div class="cm-topbar-right">
        <ng-content />
        <button
          class="gf-btn gf-btn--ghost gf-btn--icon"
          (click)="theme.toggleTheme()"
          [title]="theme.theme() === 'light' ? 'Tema escuro' : 'Tema claro'"
        >
          {{ theme.theme() === 'light' ? '◑' : '◐' }}
        </button>
        <button class="gf-btn gf-btn--ghost" type="button" (click)="logout()">Sair</button>
        @if (showMonthStepper()) {
          <div class="cm-month-stepper">
            <button class="cm-step" aria-label="Mês anterior" (click)="calendar.prevMonth()">‹</button>
            <span class="cm-step-label">{{ monthLabel() }}</span>
            <button class="cm-step" aria-label="Próximo mês" (click)="calendar.nextMonth()">›</button>
          </div>
        }
      </div>
    </header>
  `,
})
export class TopbarComponent {
  // Kept for backward compatibility with existing templates.
  readonly activeTab = input<string>('');
  readonly crumb = input<string>('');
  readonly monthLabel = input<string>('maio de 2026');
  readonly showMonthStepper = input(true);

  private router = inject(Router);
  readonly theme = inject(ThemeService);
  readonly calendar = inject(CalendarService);
  readonly auth = inject(AuthService);
  private readonly feedback = inject(UiFeedbackService);

  async logout(): Promise<void> {
    try {
      await this.auth.logout();
    } catch {
      this.feedback.error('Não foi possível sair', 'Tente de novo em instantes.');
    }
  }

  readonly displayCrumb: Signal<string>;

  constructor() {
    const url = toSignal(
      this.router.events.pipe(
        filter((e) => e instanceof NavigationEnd),
        map(() => this.router.url),
        startWith(this.router.url),
      ),
      { initialValue: this.router.url },
    );

    const pageName = computed(() => {
      const path = (url() ?? '/').replace(/^\//, '').split(/[?#]/)[0] || '';
      return PAGE_NAMES[path] ?? 'Finance';
    });

    this.displayCrumb = computed(() => this.crumb() || pageName());
  }
}
