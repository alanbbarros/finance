import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { UiFeedbackHostComponent } from './shared/ui-feedback-host/ui-feedback-host.component';
import { ConfirmHostComponent } from './shared/confirm-host/confirm-host.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, UiFeedbackHostComponent, ConfirmHostComponent],
  template: `
    <app-ui-feedback-host />
    <app-confirm-host />
    <router-outlet />
  `,
})
export class App {}
