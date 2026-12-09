import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface Me {
  name: string | null;
  email: string;
  picture: string | null;
}

/** 'checking' só na abertura do app, enquanto o /api/me não responde. */
export type AuthStatus = 'checking' | 'in' | 'out';

/**
 * Login no padrão BFF (ADR 0008): quem fala com o Google é o Spring. O Angular
 * só pergunta "quem sou eu?" (/api/me) e manda o navegador para o início do
 * fluxo. Nenhum token passa por aqui; a sessão é um cookie HttpOnly.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  static readonly LOGIN_URL = `${environment.apiBaseUrl}/oauth2/authorization/google`;

  private readonly http = inject(HttpClient);
  private readonly me = signal<Me | null>(null);
  private readonly checked = signal(false);

  readonly user = this.me.asReadonly();
  readonly status = computed<AuthStatus>(() => (!this.checked() ? 'checking' : this.me() ? 'in' : 'out'));

  /** Chamado uma vez na abertura do app (app.config.ts). Nunca falha. */
  async load(): Promise<void> {
    try {
      this.me.set(await firstValueFrom(this.http.get<Me>(`${environment.apiBaseUrl}/me`)));
    } catch (error) {
      if (!(error instanceof HttpErrorResponse) || error.status !== 401) {
        console.error('Falha ao verificar o login', error);
      }
      this.me.set(null);
    } finally {
      this.checked.set(true);
    }
  }

  login(): void {
    window.location.assign(AuthService.LOGIN_URL);
  }

  /** Só sai da tela depois que o servidor encerrou a sessão; se falhar, quem chamou mostra o erro. */
  async logout(): Promise<void> {
    await firstValueFrom(this.http.post<void>(`${environment.apiBaseUrl}/logout`, null));
    this.me.set(null);
  }

  /** A sessão expirou no meio do uso (a API respondeu 401). */
  sessionExpired(): void {
    this.me.set(null);
  }
}
