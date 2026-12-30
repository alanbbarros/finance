import {
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  computed,
  effect,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Observable, forkJoin, of, switchMap, map, finalize } from 'rxjs';
import { CurrencyInputDirective } from '../../../shared/directives/currency-input.directive';
import { HelpTipComponent } from '../../../shared/help-tip/help-tip.component';
import { TipDirective } from '../../../shared/directives/tip.directive';
import { CountUpDirective } from '../../../shared/directives/count-up.directive';
import { FinanceStoreService } from '../../../services/finance-store.service';
import { UiFeedbackService } from '../../../services/ui-feedback.service';
import { SalaryApiService } from '../../../services/api/salary-api.service';
import {
  ApiRecurringTransaction,
  RecurringApiService,
  RecurringPayload,
} from '../../../services/api/recurring-api.service';
import { fmtBRL } from '../../../data/finance.data';
import {
  DEDUCTION_KIND_LABEL,
  SALARY_ADVANCE_LABEL,
  SALARY_CATEGORY,
  SALARY_FINAL_LABEL,
  SalaryDeductionKind,
  SalaryLine,
  SalaryMonthAdjustment,
  SalaryProfile,
  emptySalaryProfile,
  monthPayments,
  newLineId,
  normalizeSalaryProfile,
  salaryBreakdown,
  upcomingSalaryPayments,
} from '../../../data/salary';
import { TransactionsApiService } from '../../../services/api/transactions-api.service';

type View = 'resumo' | 'editar';

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
type SyncState = 'none' | 'synced' | 'stale';

const KIND_TONE: Record<SalaryDeductionKind, string> = {
  inss: 'var(--info)',
  irrf: 'var(--warning)',
  consignado: 'var(--tone-debt)',
  beneficio: 'var(--tone-home)',
  outro: 'var(--muted)',
};

const QUICK_DEDUCTIONS: { label: string; kind: SalaryDeductionKind }[] = [
  { label: 'Consignado', kind: 'consignado' },
  { label: 'Plano de saúde', kind: 'beneficio' },
  { label: 'Vale-transporte', kind: 'beneficio' },
  { label: 'Vale-refeição', kind: 'beneficio' },
  { label: 'Outro desconto', kind: 'outro' },
];

@Component({
  selector: 'app-salary-modal',
  standalone: true,
  imports: [FormsModule, CurrencyInputDirective, HelpTipComponent, TipDirective, CountUpDirective],
  templateUrl: './salary-modal.component.html',
  styleUrls: [
    './salary-modal.component.css',
    './salary-modal-parts.component.css',
    './salary-modal-edit.component.css',
  ],
})
export class SalaryModalComponent {
  readonly closed = output<void>();

  private readonly api = inject(SalaryApiService);
  private readonly recurringApi = inject(RecurringApiService);
  private readonly txApi = inject(TransactionsApiService);
  private readonly store = inject(FinanceStoreService);
  private readonly feedback = inject(UiFeedbackService);

  readonly fmtBRL = fmtBRL;
  readonly kindLabel = DEDUCTION_KIND_LABEL;
  readonly kindTone = KIND_TONE;
  readonly quickDeductions = QUICK_DEDUCTIONS;
  readonly deductionKinds: SalaryDeductionKind[] = ['consignado', 'beneficio', 'outro'];

  readonly loading = signal(true);
  /** Sem o perfil salvo na mão, editar gravaria um em branco por cima dele. */
  readonly loadFailed = signal(false);
  readonly saving = signal(false);
  readonly syncing = signal(false);
  readonly view = signal<View>('resumo');

  /** Perfil salvo no servidor (null = nunca cadastrado). */
  readonly saved = signal<SalaryProfile | null>(null);
  /** Rascunho editável — o resumo também lê daqui, então a prévia é ao vivo. */
  readonly draft = signal<SalaryProfile>(emptySalaryProfile());

  readonly breakdown = computed(() => salaryBreakdown(this.draft()));
  readonly savedBreakdown = computed(() => {
    const s = this.saved();
    return s ? salaryBreakdown(s) : null;
  });

  readonly dirty = computed(
    () => JSON.stringify(this.saved() ?? emptySalaryProfile()) !== JSON.stringify(this.draft()),
  );

  /** Segmentos da barra "para onde vai o bruto". */
  readonly segments = computed(() => {
    const b = this.breakdown();
    if (b.totalEarnings <= 0) return [];
    const segs = [
      { id: 'net', label: 'Líquido', amount: Math.max(0, b.net), color: 'var(--positive)' },
      ...b.deductions
        .filter((d) => d.amount > 0)
        .map((d) => ({ id: d.id, label: d.label, amount: d.amount, color: KIND_TONE[d.kind] })),
    ];
    return segs.map((s) => ({ ...s, pct: (s.amount / b.totalEarnings) * 100 }));
  });

  /** Consignados cadastrados em Dívidas que ainda não estão no contracheque. */
  readonly payrollDebtHints = computed(() => {
    const existing = this.draft()
      .deductions.filter((d) => d.kind === 'consignado')
      .reduce((s, d) => s + d.amount, 0);
    const debts = this.store.debts().filter((d) => d.payrollDeducted && d.paidInstallments < d.totalInstallments);
    const total = debts.reduce((s, d) => s + d.monthlyAmount, 0);
    return debts.length && Math.abs(total - existing) > 0.009 ? debts : [];
  });

  readonly syncState = computed<SyncState>(() => {
    const p = this.saved();
    const b = this.savedBreakdown();
    if (!p || !b || !p.advanceRecurringId || !p.finalRecurringId) return 'none';
    const rec = this.store.recurring();
    const adv = rec.find((r) => r.id === p.advanceRecurringId);
    const fin = rec.find((r) => r.id === p.finalRecurringId);
    if (!adv || !fin) return 'none';
    const same = (a: number, x: number) => Math.abs(a - x) < 0.009;
    const ok =
      adv.active &&
      fin.active &&
      same(adv.amount, b.advance) &&
      same(fin.amount, b.final) &&
      adv.dayOfMonth === p.advance.day &&
      fin.dayOfMonth === p.finalDay;
    // Meses com exceção: a entrada agendada daquele mês precisa ter o valor ajustado.
    const today = todayIso();
    const scheduledOk = this.store
      .transactions()
      .filter(
        (t) => t.status === 'scheduled' && t.date >= today && (t.recurringId === adv.id || t.recurringId === fin.id),
      )
      .every((t) => {
        const mp = monthPayments(p, t.date.slice(0, 7), b);
        return same(t.amount, t.recurringId === adv.id ? mp.advance : mp.final);
      });
    return ok && scheduledOk ? 'synced' : 'stale';
  });

  /** Recebimentos dos próximos 90 dias (a mesma janela que a agenda projeta). */
  readonly upcoming = computed(() => upcomingSalaryPayments(this.draft(), new Date()));
  readonly upcomingTotal = computed(() => this.upcoming().reduce((s, x) => s + x.amount, 0));

  readonly hasProfile = computed(() => !!this.saved() && this.saved()!.gross > 0);

  /** Posições (em %) dos dois pagamentos na régua do mês. */
  readonly payMarks = computed(() => {
    const p = this.draft();
    const pos = (d: number) => ((Math.min(31, Math.max(1, d)) - 1) / 30) * 100;
    return { advance: pos(p.advance.day), final: pos(p.finalDay) };
  });

  private readonly destroyRef = inject(DestroyRef);
  private readonly body = viewChild<ElementRef<HTMLElement>>('body');

  constructor() {
    // Trocar de aba volta ao topo (as abas têm alturas bem diferentes).
    effect(() => {
      this.view();
      const el = this.body()?.nativeElement;
      if (el) el.scrollTop = 0;
    });

    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.loadFailed.set(false);
    this.api
      .get()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (raw) => {
          const p = raw ? normalizeSalaryProfile(raw) : null;
          this.saved.set(p);
          this.draft.set(structuredClone(p ?? emptySalaryProfile()));
          this.view.set(p && p.gross > 0 ? 'resumo' : 'editar');
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.loadFailed.set(true);
        },
      });
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (!this.saving() && !this.syncing()) this.closed.emit();
  }

  // ─── Edição ────────────────────────────────────────────────────────────────

  patch(fn: (p: SalaryProfile) => void): void {
    const next = structuredClone(this.draft());
    fn(next);
    this.draft.set(next);
  }

  setField<K extends keyof SalaryProfile>(key: K, value: SalaryProfile[K]): void {
    this.patch((p) => {
      p[key] = value;
    });
  }

  setAdvance<K extends keyof SalaryProfile['advance']>(key: K, value: SalaryProfile['advance'][K]): void {
    this.patch((p) => {
      p.advance[key] = value;
    });
  }

  /** Passa a digitar INSS/IRRF, partindo da estimativa atual. */
  useContrachequeTaxes(): void {
    const b = this.breakdown();
    this.patch((p) => {
      p.autoTaxes = false;
      p.inss = b.inss;
      p.irrf = b.irrf;
    });
  }

  addEarning(): void {
    this.patch((p) => p.earnings.push({ id: newLineId(), label: '', amount: 0 }));
  }

  addDeduction(label: string, kind: SalaryDeductionKind, amount = 0): void {
    this.patch((p) => p.deductions.push({ id: newLineId(), label, amount, kind }));
  }

  addPayrollDebts(): void {
    this.patch((p) => {
      p.deductions = p.deductions.filter((d) => d.kind !== 'consignado');
      for (const d of this.payrollDebtHints()) {
        p.deductions.push({
          id: newLineId(),
          label: `Consignado · ${d.label}`,
          amount: d.monthlyAmount,
          kind: 'consignado',
        });
      }
    });
  }

  addAdjustment(): void {
    const taken = new Set(this.draft().adjustments.map((a) => a.month));
    const d = new Date();
    let month = '';
    for (let i = 0; i < 24 && !month; i++) {
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      if (!taken.has(key)) month = key;
      d.setMonth(d.getMonth() + 1);
    }
    this.patch((p) =>
      p.adjustments.push({
        id: newLineId(),
        month,
        workedDays: 30,
        advanceOverride: null,
        finalOverride: null,
        note: '',
      }),
    );
  }

  updateAdjustment(id: string, changes: Partial<SalaryMonthAdjustment>): void {
    this.patch((p) => {
      const a = p.adjustments.find((x) => x.id === id);
      if (a) Object.assign(a, changes);
      p.adjustments.sort((x, y) => x.month.localeCompare(y.month));
    });
  }

  setWorkedDays(id: string, value: number | string | null): void {
    const n = value === null || value === '' ? null : Math.min(30, Math.max(0, Number(value)));
    this.updateAdjustment(id, { workedDays: n === null || Number.isNaN(n) ? null : n });
  }

  removeAdjustment(id: string): void {
    this.patch((p) => {
      p.adjustments = p.adjustments.filter((a) => a.id !== id);
    });
  }

  /** Prévia do mês da exceção (o que vai cair no dia 15 e no fim). */
  adjustmentPreview(a: SalaryMonthAdjustment) {
    return monthPayments(this.draft(), a.month, this.breakdown());
  }

  monthName(month: string): string {
    const [y, m] = month.split('-').map(Number);
    if (!y || !m) return '';
    return new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  }

  shortDate(date: string): string {
    const [y, m, d] = date.split('-').map(Number);
    const label = new Date(y, m - 1, d).toLocaleDateString('pt-BR', {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
    });
    return label.charAt(0).toUpperCase() + label.slice(1);
  }

  removeLine(list: 'earnings' | 'deductions', id: string): void {
    this.patch((p) => {
      p[list] = p[list].filter((l: SalaryLine) => l.id !== id);
    });
  }

  updateLine(list: 'earnings' | 'deductions', id: string, changes: Partial<SalaryLine>): void {
    this.patch((p) => {
      const line = p[list].find((l: SalaryLine) => l.id === id);
      if (line) Object.assign(line, changes);
    });
  }

  cancelEdit(): void {
    const s = this.saved();
    if (!s) {
      this.closed.emit();
      return;
    }
    this.draft.set(structuredClone(s));
    this.view.set('resumo');
  }

  // ─── Persistência ──────────────────────────────────────────────────────────

  save(): void {
    const draft = this.draft();
    if (draft.gross <= 0) {
      this.feedback.error('Informe o salário base.', 'É o valor de "Salário" na coluna de proventos do contracheque.');
      return;
    }
    if (!this.storeReady()) return;
    this.saving.set(true);
    const wasSynced = this.syncState() !== 'none';
    // Os ids das recorrências pertencem ao perfil salvo, não ao rascunho.
    const toSave: SalaryProfile = {
      ...structuredClone(draft),
      advanceRecurringId: this.saved()?.advanceRecurringId ?? null,
      finalRecurringId: this.saved()?.finalRecurringId ?? null,
      updatedAt: new Date().toISOString(),
    };

    // Se a agenda já foi gerada, mantém as duas entradas em sincronia com o novo valor.
    const request = (wasSynced ? this.syncRecurring(toSave) : of(toSave)).pipe(
      switchMap((p) => this.api.save(p)),
      map((raw) => normalizeSalaryProfile(raw)),
      finalize(() => this.saving.set(false)),
    );

    this.feedback
      .track('salary:save', request, {
        success: wasSynced ? 'Salário salvo e agenda atualizada.' : 'Salário salvo.',
        error: 'Não foi possível salvar o salário.',
      })
      .subscribe({
        next: (p) => {
          this.saved.set(p);
          this.draft.set(structuredClone(p));
          this.view.set('resumo');
        },
        error: () => {},
      });
  }

  /** Cria ou atualiza as duas recorrências (dia 15 e fim do mês). */
  syncAgenda(): void {
    const current = this.saved();
    if (!current || !this.storeReady()) return;
    this.syncing.set(true);
    const request = this.syncRecurring(structuredClone(current)).pipe(
      switchMap((p) => this.api.save(p)),
      map((raw) => normalizeSalaryProfile(raw)),
      finalize(() => this.syncing.set(false)),
    );
    this.feedback
      .track('salary:sync', request, {
        success: 'Entradas do salário lançadas na agenda.',
        error: 'Não foi possível lançar o salário na agenda.',
      })
      .subscribe({
        next: (p) => {
          const hadEdits = this.dirty();
          this.saved.set(p);
          this.draft.set(
            hadEdits
              ? {
                  ...this.draft(),
                  advanceRecurringId: p.advanceRecurringId,
                  finalRecurringId: p.finalRecurringId,
                  updatedAt: p.updatedAt,
                }
              : structuredClone(p),
          );
        },
        error: () => {},
      });
  }

  /** Sem as recorrências carregadas, a sincronia não acharia as do salário e criaria outras. */
  private storeReady(): boolean {
    if (!this.store.loading() && !this.store.loadFailed()) return true;
    this.feedback.warning(
      'Os lançamentos ainda não carregaram.',
      'Espere a tela terminar de carregar e tente de novo.',
    );
    return false;
  }

  /**
   * Compara com o que está no servidor, e não com a lista da tela: se uma
   * recarga anterior falhou, a lista não tem as recorrências do salário e
   * tentar de novo criaria outras.
   */
  private syncRecurring(profile: SalaryProfile): Observable<SalaryProfile> {
    return this.recurringApi.list().pipe(
      switchMap((recurring) => this.upsertRecurring(profile, recurring)),
      switchMap((synced) => this.applyMonthAdjustments(synced).pipe(map(() => synced))),
      switchMap((synced) => this.store.refreshRecurringAndTransactions().pipe(map(() => synced))),
    );
  }

  private upsertRecurring(profile: SalaryProfile, recurring: ApiRecurringTransaction[]): Observable<SalaryProfile> {
    const b = salaryBreakdown(profile);
    const today = new Date();
    const startDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const payload = (label: string, amount: number, day: number): RecurringPayload => ({
      label,
      amount,
      dayOfMonth: day,
      category: SALARY_CATEGORY,
      cardId: null,
      startDate,
      endDate: null,
      currentInstallment: null,
      totalInstallments: null,
      active: true,
    });

    const upsert = (id: string | null, body: RecurringPayload) => {
      // Rede de segurança: reaproveita uma recorrência de salário com o mesmo nome em vez de duplicar.
      const prev =
        recurring.find((r) => r.id === id) ??
        recurring.find((r) => r.category === SALARY_CATEGORY && r.label === body.label);
      return prev
        ? this.recurringApi.update(prev.id, { ...body, startDate: prev.startDate })
        : this.recurringApi.create(body);
    };

    return forkJoin({
      adv: upsert(profile.advanceRecurringId, payload(SALARY_ADVANCE_LABEL, b.advance, profile.advance.day)),
      fin: upsert(profile.finalRecurringId, payload(SALARY_FINAL_LABEL, b.final, profile.finalDay)),
    }).pipe(map(({ adv, fin }) => ({ ...profile, advanceRecurringId: adv.id, finalRecurringId: fin.id })));
  }

  /**
   * A recorrência gera o valor padrão; nos meses com exceção (férias etc.)
   * corrige a entrada agendada daquele mês para o valor do mês.
   */
  private applyMonthAdjustments(p: SalaryProfile): Observable<void> {
    const b = salaryBreakdown(p);
    const today = todayIso();
    return this.txApi.list().pipe(
      switchMap((transactions) => {
        const updates = transactions
          .filter(
            (t) =>
              t.status === 'scheduled' &&
              t.date >= today &&
              (t.recurringId === p.advanceRecurringId || t.recurringId === p.finalRecurringId),
          )
          .map((t) => {
            const mp = monthPayments(p, t.date.slice(0, 7), b);
            const amount = t.recurringId === p.advanceRecurringId ? mp.advance : mp.final;
            return { t, amount };
          })
          .filter(({ t, amount }) => Math.abs(t.amount - amount) >= 0.009)
          .map(({ t, amount }) =>
            this.txApi.update(t.id, {
              date: t.date,
              amount,
              category: t.category,
              label: t.label,
              status: 'scheduled',
              cardId: null,
              thirdParty: false,
            }),
          );
        return updates.length ? forkJoin(updates).pipe(map(() => undefined)) : of(undefined);
      }),
    );
  }

  // ─── Helpers de template ───────────────────────────────────────────────────

  pct(v: number): string {
    return `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
  }

  dayLabel(day: number): string {
    return day >= 28 ? 'último dia útil' : `dia ${day}`;
  }

  updatedLabel(): string {
    const at = this.saved()?.updatedAt;
    if (!at) return '';
    return new Date(at).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
  }
}
