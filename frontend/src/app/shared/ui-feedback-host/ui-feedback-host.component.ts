import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { FinanceStoreService } from '../../services/finance-store.service';
import { UiFeedbackService } from '../../services/ui-feedback.service';

@Component({
  selector: 'app-ui-feedback-host',
  standalone: true,
  templateUrl: './ui-feedback-host.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './ui-feedback-host.component.css',
})
export class UiFeedbackHostComponent {
  readonly feedback = inject(UiFeedbackService);
  readonly store = inject(FinanceStoreService);
}
