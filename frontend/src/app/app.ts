import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { UiFeedbackHostComponent } from './shared/ui-feedback-host/ui-feedback-host.component';
import { ConfirmHostComponent } from './shared/confirm-host/confirm-host.component';
import { LoginComponent } from './shared/login/login.component';
import { AuthService } from './services/auth/auth.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, UiFeedbackHostComponent, ConfirmHostComponent, LoginComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    @switch (auth.status()) {
      @case ('in') {
        <app-ui-feedback-host />
        <app-confirm-host />
        <router-outlet />
      }
      @case ('out') {
        <app-login />
      }
    }
  `,
})
export class App {
  readonly auth = inject(AuthService);
}
