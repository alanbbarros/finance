import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { AuthService } from '../../services/auth/auth.service';

/** Tela de quem não está logado. Sem redirect automático: depois de "Sair", o app não entra de novo sozinho. */
@Component({
  selector: 'app-login',
  standalone: true,
  template: `
    <main class="login">
      <section class="login-card">
        <span class="login-brand">Finance</span>
        <p class="login-text">Entre com a conta Google autorizada para ver suas finanças.</p>
        <button class="gf-btn gf-btn--primary" type="button" (click)="auth.login()">Entrar com Google</button>
      </section>
    </main>
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: `
    .login {
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 24px;
      background: var(--bg);
    }
    .login-card {
      display: grid;
      gap: 16px;
      justify-items: start;
      max-width: 360px;
      padding: 32px;
      border: 1px solid var(--hairline);
      border-radius: 12px;
      background: var(--surface);
    }
    .login-brand {
      font-size: 20px;
      font-weight: 600;
      color: var(--ink);
    }
    .login-text {
      margin: 0;
      color: var(--ink-2);
    }
  `,
})
export class LoginComponent {
  readonly auth = inject(AuthService);
}
