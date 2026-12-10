import { Component, HostListener, Signal, computed, inject, input, signal } from '@angular/core';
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

/** Rotas que moram na folha "Mais" da barra de baixo (celular). */
const MORE_ROUTES = ['dividas', 'acerto'];

const TODAY_LABEL = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });

@Component({
  selector: 'app-topbar',
  standalone: true,
  imports: [RouterLink, RouterLinkActive],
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
        <!-- Só no celular: título da página e a data de hoje. -->
        <div class="cm-m-title">
          <strong>{{ displayCrumb() }}</strong>
          <span>{{ todayLabel }}</span>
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
          class="gf-btn gf-btn--ghost gf-btn--icon cm-theme-btn"
          (click)="theme.toggleTheme()"
          [title]="theme.theme() === 'light' ? 'Tema escuro' : 'Tema claro'"
          [attr.aria-label]="theme.theme() === 'light' ? 'Tema escuro' : 'Tema claro'"
        >
          {{ theme.theme() === 'light' ? '◑' : '◐' }}
        </button>
        <button class="gf-btn gf-btn--ghost cm-logout-btn" type="button" (click)="logout()">Sair</button>
        @if (showMonthStepper()) {
          <div class="cm-month-stepper">
            <button class="cm-step" aria-label="Mês anterior" (click)="calendar.prevMonth()">‹</button>
            <span class="cm-step-label">{{ monthLabel() }}</span>
            <button class="cm-step" aria-label="Próximo mês" (click)="calendar.nextMonth()">›</button>
          </div>
        }
      </div>
    </header>

    <!-- Celular: navegação no alcance do polegar. Escondida no desktop (mobile.css). -->
    <nav class="mnav" aria-label="Navegação principal">
      <a class="mnav-item" routerLink="/" routerLinkActive="is-active" [routerLinkActiveOptions]="{ exact: true }">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z" />
        </svg>
        <span>Visão</span>
      </a>
      <a class="mnav-item" routerLink="/lancamentos" routerLinkActive="is-active">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M8 6h12M8 12h12M8 18h12" />
          <circle class="dot" cx="4" cy="6" r="1.1" />
          <circle class="dot" cx="4" cy="12" r="1.1" />
          <circle class="dot" cx="4" cy="18" r="1.1" />
        </svg>
        <span>Lançamentos</span>
      </a>
      <a class="mnav-item" routerLink="/cartoes" routerLinkActive="is-active">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="5.5" width="18" height="13" rx="2.5" />
          <path d="M3 10h18M7 15h4" />
        </svg>
        <span>Cartões</span>
      </a>
      <a class="mnav-item" routerLink="/orcamento" routerLinkActive="is-active">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 3v9l6.4 6.4" />
          <circle cx="12" cy="12" r="9" />
        </svg>
        <span>Orçamento</span>
      </a>
      <button
        type="button"
        class="mnav-item"
        [class.is-active]="inMoreRoute()"
        [attr.aria-expanded]="moreOpen()"
        (click)="moreOpen.set(!moreOpen())"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle class="dot" cx="5" cy="12" r="1.6" />
          <circle class="dot" cx="12" cy="12" r="1.6" />
          <circle class="dot" cx="19" cy="12" r="1.6" />
        </svg>
        <span>Mais</span>
      </button>
    </nav>

    @if (moreOpen()) {
      <div class="mnav-sheet-backdrop">
        <button type="button" class="mnav-sheet-scrim" aria-label="Fechar" (click)="moreOpen.set(false)"></button>
        <div class="mnav-sheet" role="dialog" aria-label="Mais opções">
          <span class="mnav-sheet-grip" aria-hidden="true"></span>
          <a class="mnav-sheet-item" routerLink="/dividas" routerLinkActive="is-active" (click)="moreOpen.set(false)">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 19h16M6 16V9m4 7V9m4 7V9m4 7V9M3 8l9-5 9 5z" />
            </svg>
            <span><b>Dívidas</b><small>Empréstimos e plano de quitação</small></span>
          </a>
          <a class="mnav-sheet-item" routerLink="/acerto" routerLinkActive="is-active" (click)="moreOpen.set(false)">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M7 7h11l-3-3M17 17H6l3 3" />
            </svg>
            <span><b>Acerto</b><small>Repasse do mês com o pai</small></span>
          </a>
          <button type="button" class="mnav-sheet-item" (click)="theme.toggleTheme()">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
            </svg>
            <span
              ><b>{{ theme.theme() === 'light' ? 'Tema escuro' : 'Tema claro' }}</b
              ><small>Muda as cores do app</small></span
            >
          </button>
          <button type="button" class="mnav-sheet-item mnav-sheet-item--danger" (click)="logout()">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 16l-4-4 4-4M6 12h10" />
            </svg>
            <span><b>Sair</b><small>Encerrar a sessão neste aparelho</small></span>
          </button>
        </div>
      </div>
    }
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

  readonly moreOpen = signal(false);
  readonly todayLabel = TODAY_LABEL.format(new Date());

  @HostListener('document:keydown.escape')
  closeMore(): void {
    this.moreOpen.set(false);
  }

  async logout(): Promise<void> {
    try {
      await this.auth.logout();
    } catch {
      this.feedback.error('Não foi possível sair', 'Tente de novo em instantes.');
    }
  }

  readonly displayCrumb: Signal<string>;
  readonly inMoreRoute: Signal<boolean>;

  constructor() {
    const url = toSignal(
      this.router.events.pipe(
        filter((e) => e instanceof NavigationEnd),
        map(() => this.router.url),
        startWith(this.router.url),
      ),
      { initialValue: this.router.url },
    );

    const path = computed(() => (url() ?? '/').replace(/^\//, '').split(/[?#]/)[0] || '');
    const pageName = computed(() => PAGE_NAMES[path()] ?? 'Finance');

    this.displayCrumb = computed(() => this.crumb() || pageName());
    this.inMoreRoute = computed(() => MORE_ROUTES.includes(path()));
  }
}
