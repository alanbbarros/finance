import {
  Component,
  EventEmitter,
  Output,
  computed,
  inject,
  input,
  signal,
  ChangeDetectionStrategy,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { FinanceStoreService, StoredCategory } from '../../services/finance-store.service';
import { ToneKey } from '../../data/finance.data';
import { UiFeedbackService } from '../../services/ui-feedback.service';
import { ConfirmService } from '../../services/confirm.service';
import { TipDirective } from '../directives/tip.directive';

interface FormState {
  slug: string;
  label: string;
  kind: 'income' | 'expense';
  tone: ToneKey;
}

const TONE_OPTIONS: { value: ToneKey; label: string }[] = [
  { value: 'positive', label: 'Verde' },
  { value: 'food', label: 'Comida' },
  { value: 'transport', label: 'Transporte' },
  { value: 'home', label: 'Casa' },
  { value: 'health', label: 'Saúde' },
  { value: 'leisure', label: 'Lazer' },
  { value: 'card', label: 'Cartão' },
  { value: 'debt', label: 'Dívida' },
  { value: 'misc', label: 'Geral' },
];

@Component({
  selector: 'app-category-manager',
  standalone: true,
  imports: [FormsModule, TipDirective],
  templateUrl: './category-manager.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './category-manager.component.css',
})
export class CategoryManagerComponent {
  private readonly store = inject(FinanceStoreService);
  private readonly feedback = inject(UiFeedbackService);
  private readonly confirm = inject(ConfirmService);

  readonly open = input<boolean>(false);
  @Output() readonly closed = new EventEmitter<void>();

  readonly toneOptions = TONE_OPTIONS;
  readonly categories = computed(() => this.store.categories());
  readonly editingId = signal<string | null>(null);
  readonly creating = signal(false);
  readonly formError = signal<string | null>(null);

  form: FormState = this.blank();

  private blank(): FormState {
    return { slug: '', label: '', kind: 'expense', tone: 'misc' };
  }

  startCreate(): void {
    this.form = this.blank();
    this.editingId.set(null);
    this.formError.set(null);
    this.creating.set(true);
  }

  startEdit(c: StoredCategory): void {
    this.form = { slug: c.slug, label: c.label, kind: c.kind, tone: c.tone };
    this.editingId.set(c.id);
    this.formError.set(null);
    this.creating.set(false);
  }

  cancelEdit(): void {
    this.editingId.set(null);
    this.creating.set(false);
  }

  save(): void {
    const slug = this.form.slug
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '-');
    this.formError.set(null);
    if (!slug || !this.form.label.trim()) {
      const message = 'Informe nome e slug da categoria.';
      this.formError.set(message);
      this.feedback.warning('Revise a categoria.', message);
      return;
    }
    const payload = {
      slug,
      label: this.form.label.trim(),
      kind: this.form.kind,
      tone: this.form.tone,
    };
    const id = this.editingId();
    const request = id ? this.store.updateCategory(id, payload) : this.store.addCategory(payload);
    request.subscribe({
      next: () => this.cancelEdit(),
      error: (err) => this.formError.set(this.feedback.errorMessage(err)),
    });
  }

  async archive(c: StoredCategory): Promise<void> {
    if (this.feedback.isPending(`category:archive:${c.id}`)) return;
    const ok = await this.confirm.ask({
      title: 'Arquivar categoria?',
      message: `"${c.label}" deixa de aparecer nas listas. Os lançamentos antigos mantêm o histórico.`,
      confirmLabel: 'Arquivar',
      tone: 'danger',
    });
    if (!ok) return;
    this.store.archiveCategory(c.id).subscribe({
      next: () => {
        if (this.editingId() === c.id) this.cancelEdit();
      },
      error: () => {},
    });
  }

  suggestSlug(): void {
    if (!this.form.slug && this.form.label) {
      this.form.slug = this.form.label
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
    }
  }

  isSaving(): boolean {
    const id = this.editingId();
    return id ? this.feedback.isPending(`category:update:${id}`) : this.feedback.isPending('category:create');
  }

  isArchiving(id: string): boolean {
    return this.feedback.isPending(`category:archive:${id}`);
  }

  close(): void {
    if (this.isSaving()) return;
    this.closed.emit();
  }
}
