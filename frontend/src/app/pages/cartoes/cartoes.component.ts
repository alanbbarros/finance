import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TopbarComponent } from '../../shared/topbar/topbar.component';
import { CurrencyInputDirective } from '../../shared/directives/currency-input.directive';
import { HelpTipComponent } from '../../shared/help-tip/help-tip.component';
import { TipDirective } from '../../shared/directives/tip.directive';
import { FinanceStoreService } from '../../services/finance-store.service';
import { UiFeedbackService } from '../../services/ui-feedback.service';
import { ConfirmService } from '../../services/confirm.service';
import { CardBrand, CreditCard, fmtBRL } from '../../data/finance.data';
import { CardInvoice, CardPayload, CardsApiService } from '../../services/api/cards-api.service';

const COLOR_PALETTE = [
  '#8a05be',
  '#FF7A00',
  '#EC7000',
  '#0a2540',
  '#0f9d58',
  '#d62828',
  '#1d4ed8',
  '#0891b2',
  '#7f1d1d',
  '#374151',
];

const BRAND_OPTIONS: { value: CardBrand; label: string }[] = [
  { value: 'VISA', label: 'Visa' },
  { value: 'MASTER', label: 'Master' },
  { value: 'ELO', label: 'Elo' },
  { value: 'AMEX', label: 'Amex' },
  { value: 'HIPER', label: 'Hipercard' },
  { value: 'OUTRO', label: 'Outra' },
];

const MONTHS_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const MONTHS_FULL = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];
const LAST_CLOSED_INVOICE_OFFSET = 0;
const OPEN_INVOICE_OFFSET = 1;

export type InvoiceStatus = 'paga' | 'aberta' | 'vencida' | 'atual' | 'proxima' | 'vazia' | 'sem-confirmacao';

export interface UrgentCard {
  value: number;
  name: string;
  diffDays: number;
  status: InvoiceStatus;
}

export interface CardsSummary {
  openTotal: number;
  openCount: number;
  paidTotal: number;
  paidCount: number;
  urgent: UrgentCard | null;
}

export interface InvoiceWindow {
  offset: number;
  key: string;
  label: string;
  period: string;
  closeDate: string; // ISO: '2026-06-08'
  dueDate: string; // ISO: '2026-06-16'
  displayClose: string; // '08/06'
  displayDue: string; // '16/06'
  status: InvoiceStatus;
}

interface CardForm {
  name: string;
  brand: CardBrand;
  last4: string;
  creditLimit: number;
  closeDay: number;
  invoiceDue: number;
  color: string;
}

@Component({
  selector: 'app-cartoes',
  standalone: true,
  imports: [TopbarComponent, FormsModule, CurrencyInputDirective, HelpTipComponent, TipDirective],
  templateUrl: './cartoes.component.html',
  styleUrl: './cartoes.component.css',
})
export class CartoesComponent {
  private store = inject(FinanceStoreService);
  private cardsApi = inject(CardsApiService);
  private feedback = inject(UiFeedbackService);
  private confirm = inject(ConfirmService);

  readonly fmtBRL = fmtBRL;
  readonly palette = COLOR_PALETTE;
  readonly brands = BRAND_OPTIONS;
  readonly cards = this.store.cards;

  // ─── Per-card invoice navigator state ────────────────────────────────────
  private readonly _invoiceOffset = signal<Record<string, number>>({});
  private readonly _expandedMap = signal<Record<string, boolean>>({});
  private readonly _invoiceCache = signal<Record<string, CardInvoice | null>>({});
  private readonly _loadingKeys = signal<Set<string>>(new Set());
  private invoiceRevision = 0;

  constructor() {
    effect(() => {
      const cards = this.cards();
      untracked(() => {
        this.invoiceRevision++;
        this._invoiceCache.set({});
        this._loadingKeys.set(new Set());
        for (const card of cards) {
          const windows = this.buildInvoiceWindows(card);
          const win = windows[this.getInvoiceIdx(card.id, windows)];
          const hasSummary = win.offset === LAST_CLOSED_INVOICE_OFFSET || win.offset === OPEN_INVOICE_OFFSET;
          if (this.isExpanded(card.id) || !hasSummary) this.ensureLoaded(card.id, win);
        }
      });
    });
  }

  // ─── KPI summary ─────────────────────────────────────────────────────────
  readonly summary = computed<CardsSummary>(() => {
    const cs = this.cards();
    let openTotal = 0,
      openCount = 0,
      paidTotal = 0,
      paidCount = 0;
    const urgentCandidates: UrgentCard[] = [];

    const today = this.todayDate();

    cs.forEach((card) => {
      for (const invoice of card.unpaidInvoices ?? []) {
        openTotal += invoice.total;
        openCount++;
        const due = this.parseISODate(invoice.dueDate);
        const diffDays = this.diffDays(today, due);
        urgentCandidates.push({
          value: invoice.total,
          name: card.name,
          diffDays,
          status: diffDays < 0 ? 'vencida' : 'aberta',
        });
      }
      if (card.paid) {
        paidTotal += card.bill;
        paidCount++;
      }
    });

    urgentCandidates.sort((a, b) => a.diffDays - b.diffDays);
    const urgent: UrgentCard | null = urgentCandidates[0] ?? null;
    return { openTotal, openCount, paidTotal, paidCount, urgent };
  });

  // ─── Invoice windows ──────────────────────────────────────────────────────
  buildInvoiceWindows(card: CreditCard): InvoiceWindow[] {
    const today = this.todayDate();
    const selected = this._invoiceOffset()[card.id] ?? OPEN_INVOICE_OFFSET;
    const maxFutureOffset = Math.max(2, selected + 1);
    const headlineClose = this.lastClosedDate(card, today);
    const hy = headlineClose.getFullYear(),
      hm = headlineClose.getMonth();
    const history = [
      ...(card.paidCloseDates ?? []),
      ...(card.unpaidInvoices ?? []).map((invoice) => invoice.closeDate),
    ];
    if (card.legacyLastPaidCloseDate) history.push(card.legacyLastPaidCloseDate);
    for (const tx of this.store.transactions()) {
      if (tx.cardId === card.id) history.push(tx.date);
    }
    const first = history.reduce(
      (offset, date) => {
        const past = this.parseISODate(date);
        return Math.min(offset, (past.getFullYear() - hy) * 12 + past.getMonth() - hm);
      },
      Math.min(-2, selected),
    );
    const unpaid = new Set(card.unpaidInvoices?.map((invoice) => invoice.closeDate));
    const paid = new Set(card.paidCloseDates);

    const windows: InvoiceWindow[] = [];
    for (let offset = first; offset <= maxFutureOffset; offset++) {
      let yr = hy,
        mo = hm + offset;
      while (mo < 0) {
        mo += 12;
        yr--;
      }
      while (mo >= 12) {
        mo -= 12;
        yr++;
      }

      const thisClose = this.dateInMonth(yr, mo, card.closeDay);
      const closeDate = this.toISO(thisClose);
      const prevClose = this.dateInMonth(yr, mo - 1, card.closeDay);
      const periodStart = new Date(prevClose.getTime() + 86400000);
      const thisDue = this.dueDateFor(thisClose, card.closeDay, card.invoiceDue);

      let status: InvoiceStatus;
      if (paid.has(closeDate) || card.legacyLastPaidCloseDate === closeDate) {
        status = 'paga';
      } else if (unpaid.has(closeDate)) {
        status = thisDue < today ? 'vencida' : 'aberta';
      } else if (offset <= LAST_CLOSED_INVOICE_OFFSET) {
        status = card.legacyLastPaidCloseDate && closeDate < card.legacyLastPaidCloseDate ? 'sem-confirmacao' : 'vazia';
      } else if (offset === OPEN_INVOICE_OFFSET) {
        status = 'atual';
      } else {
        status = 'proxima';
      }

      windows.push({
        offset,
        key: `${MONTHS_SHORT[mo]}-${yr}`,
        label: MONTHS_FULL[mo],
        period: `${this.dayStr(periodStart)} – ${this.dayStr(thisClose)}`,
        closeDate,
        dueDate: this.toISO(thisDue),
        displayClose: this.dayStr(thisClose),
        displayDue: this.dayStr(thisDue),
        status,
      });
    }
    return windows;
  }

  // ─── Navigation ───────────────────────────────────────────────────────────
  getInvoiceIdx(cardId: string, windows: InvoiceWindow[]): number {
    return windows.findIndex((win) => win.offset === (this._invoiceOffset()[cardId] ?? OPEN_INVOICE_OFFSET));
  }

  isExpanded(cardId: string): boolean {
    return this._expandedMap()[cardId] ?? false;
  }

  prevInvoice(card: CreditCard, windows: InvoiceWindow[]): void {
    const idx = this.getInvoiceIdx(card.id, windows);
    if (idx <= 0) return;
    const target = windows[idx - 1];
    this._invoiceOffset.update((m) => ({ ...m, [card.id]: target.offset }));
    this._expandedMap.update((m) => ({ ...m, [card.id]: false }));
    if (target.offset !== LAST_CLOSED_INVOICE_OFFSET) this.ensureLoaded(card.id, target);
  }

  nextInvoice(card: CreditCard, windows: InvoiceWindow[]): void {
    const idx = this.getInvoiceIdx(card.id, windows);
    if (!this.canNavigateNext(card, windows[idx])) return;
    const target = windows[idx + 1];
    this._invoiceOffset.update((m) => ({ ...m, [card.id]: target.offset }));
    this._expandedMap.update((m) => ({ ...m, [card.id]: false }));
    if (target.offset !== LAST_CLOSED_INVOICE_OFFSET) this.ensureLoaded(card.id, target);
  }

  canNavigateNext(card: CreditCard, win: InvoiceWindow): boolean {
    if (win.offset < 2) return true;
    const cached = this._invoiceCache()[this.cacheKey(card.id, win)];
    return !!cached && (cached.transactions.length > 0 || cached.installments.length > 0);
  }

  toggleItems(card: CreditCard, windows: InvoiceWindow[]): void {
    const expanded = this.isExpanded(card.id);
    if (!expanded) {
      const idx = this.getInvoiceIdx(card.id, windows);
      this.ensureLoaded(card.id, windows[idx]);
    }
    this._expandedMap.update((m) => ({ ...m, [card.id]: !expanded }));
  }

  private ensureLoaded(cardId: string, win: InvoiceWindow): void {
    const key = this.cacheKey(cardId, win);
    const cache = this._invoiceCache();
    if (cache[key]) return;
    const loading = this._loadingKeys();
    if (loading.has(key)) return;
    this._loadingKeys.update((s) => new Set([...s, key]));
    const revision = this.invoiceRevision;
    this.feedback
      .track(`invoice:load:${key}`, this.cardsApi.invoice(cardId, win.closeDate), {
        error: 'Nao foi possivel carregar a fatura.',
      })
      .subscribe({
        next: (inv) => {
          if (revision !== this.invoiceRevision) return;
          this._invoiceCache.update((m) => ({ ...m, [key]: inv }));
          this._loadingKeys.update((s) => {
            const n = new Set(s);
            n.delete(key);
            return n;
          });
        },
        error: () => {
          if (revision !== this.invoiceRevision) return;
          this._invoiceCache.update((m) => ({ ...m, [key]: null }));
          this._loadingKeys.update((s) => {
            const n = new Set(s);
            n.delete(key);
            return n;
          });
        },
      });
  }

  cacheKey(cardId: string, win: InvoiceWindow): string {
    return `${cardId}:${win.closeDate}`;
  }

  getCachedInvoice(key: string): CardInvoice | null | undefined {
    const c = this._invoiceCache();
    return key in c ? c[key] : undefined;
  }

  isLoadingInvoice(key: string): boolean {
    return this._loadingKeys().has(key) || this.feedback.isPending(`invoice:load:${key}`);
  }

  // ─── Invoice value & meta ─────────────────────────────────────────────────
  getInvoiceAmount(card: CreditCard, win: InvoiceWindow): number | null {
    const cached = this._invoiceCache()[this.cacheKey(card.id, win)];
    if (cached !== undefined && cached !== null) return cached.total;
    if (win.offset === LAST_CLOSED_INVOICE_OFFSET) return card.bill;
    if (win.offset === OPEN_INVOICE_OFFSET) return card.nextBill;
    return card.unpaidInvoices?.find((invoice) => invoice.closeDate === win.closeDate)?.total ?? null;
  }

  limitParcelado(card: CreditCard): number {
    return card.installments.reduce((s, i) => s + i.monthly * Math.max(0, i.remaining), 0);
  }

  limitAVista(card: CreditCard): number {
    const startDate = this.limitUsageStartDate(card);
    const today = this.toISO(this.todayDate());
    const unpaid = new Set(card.unpaidInvoices?.map((invoice) => invoice.closeDate));
    return (
      this.store
        .transactions()
        .filter((tx) => tx.cardId === card.id)
        .filter((tx) => tx.amount < 0)
        // Assinatura dos próximos meses ainda não foi cobrada: não ocupa limite.
        .filter((tx) => tx.status !== 'scheduled' || tx.date <= today)
        .filter((tx) => {
          const date = this.parseISODate(tx.date);
          if (date >= startDate) return true;
          const month = date.getMonth();
          const sameMonthClose = this.dateInMonth(date.getFullYear(), month, card.closeDay);
          const close =
            date <= sameMonthClose ? sameMonthClose : this.dateInMonth(date.getFullYear(), month + 1, card.closeDay);
          return unpaid.has(this.toISO(close));
        })
        .reduce((sum, tx) => sum + Math.abs(tx.amount), 0)
    );
  }

  private limitUsageStartDate(card: CreditCard): Date {
    const close = this.lastClosedDate(card, this.todayDate());
    return new Date(close.getFullYear(), close.getMonth(), close.getDate() + 1);
  }

  private lastClosedDate(card: CreditCard, today: Date): Date {
    if (card.lastClosedDate) return this.parseISODate(card.lastClosedDate);

    const year = today.getFullYear();
    const month = today.getMonth();
    const close = this.dateInMonth(year, month, card.closeDay);
    return close > today ? this.dateInMonth(year, month - 1, card.closeDay) : close;
  }

  availableLimit(card: CreditCard): number {
    const limit = card.creditLimit ?? 0;
    return Math.max(0, limit - this.limitParcelado(card) - this.limitAVista(card));
  }

  limitParceladoWidth(card: CreditCard): number {
    const limit = card.creditLimit ?? 0;
    return limit > 0 ? Math.min(100, (this.limitParcelado(card) / limit) * 100) : 0;
  }

  limitAVistaWidth(card: CreditCard): number {
    const limit = card.creditLimit ?? 0;
    if (limit <= 0) return 0;
    const remainingTrack = Math.max(0, 100 - this.limitParceladoWidth(card));
    return Math.min(remainingTrack, (this.limitAVista(card) / limit) * 100);
  }

  daysFromDue(isoDate: string): number {
    return this.diffDays(this.todayDate(), this.parseISODate(isoDate));
  }

  urgentDiffText(diff: number): string {
    if (diff < 0) return `vencida há ${-diff}d`;
    if (diff === 0) return 'vence hoje';
    if (diff === 1) return 'vence amanhã';
    return `vence em ${diff} dias`;
  }

  dueText(win: InvoiceWindow, effStatus: InvoiceStatus): string {
    if (effStatus === 'paga') return 'paga';
    if (effStatus === 'atual') return 'acumulando';
    if (effStatus === 'proxima') return 'ainda não fechou';
    if (effStatus === 'vazia') return 'sem valor a pagar';
    if (effStatus === 'sem-confirmacao') return 'histórico sem confirmação de baixa';
    const diff = this.daysFromDue(win.dueDate);
    if (diff < 0) return `vencida há ${-diff} ${-diff === 1 ? 'dia' : 'dias'}`;
    if (diff === 0) return 'vence hoje';
    if (diff === 1) return 'vence amanhã';
    return `vence em ${diff} dias`;
  }

  formatTxDate(isoDate: string): string {
    const [, m, d] = isoDate.split('-');
    return `${d}/${m}`;
  }

  getCategoryLabel(slug: string): string {
    return this.store.categories().find((c) => c.slug === slug)?.label ?? slug;
  }

  markPaidForCard(card: CreditCard, win: InvoiceWindow): void {
    if (this.feedback.isPending(`card:paid:${card.id}`)) return;
    this.store.markCardPaid(card.id, win.closeDate).subscribe({ error: () => {} });
  }

  // ─── Card identity helpers ────────────────────────────────────────────────
  cardMark(card: CreditCard): string {
    return card.name.slice(0, 2).toUpperCase();
  }

  brandLabel(b: CardBrand | null | undefined): string {
    return this.brands.find((x) => x.value === b)?.label ?? '';
  }

  // ─── Add-purchase drawer ──────────────────────────────────────────────────
  readonly purchaseOpen = signal(false);
  readonly selectedCardId = signal<string | null>(null);
  readonly purchaseFormError = signal<string | null>(null);
  addForm = { label: '', total: 0, installments: 1, date: '' };

  readonly selectedCard = computed(() => {
    const id = this.selectedCardId();
    return id ? (this.cards().find((c) => c.id === id) ?? null) : null;
  });

  openAddPurchase(cardId: string): void {
    this.selectedCardId.set(cardId);
    this.addForm = { label: '', total: 0, installments: 1, date: this.toISO(this.todayDate()) };
    this.purchaseFormError.set(null);
    this.purchaseOpen.set(true);
  }

  closePurchase(): void {
    if (this.isPurchaseSaving()) return;
    this.purchaseOpen.set(false);
    this.purchaseFormError.set(null);
  }

  saveAddPurchase(): void {
    const id = this.selectedCardId();
    this.purchaseFormError.set(null);
    if (!id || !this.addForm.label.trim() || this.addForm.total <= 0 || this.addForm.installments < 1) {
      const message = 'Informe descrição, valor e quantidade de parcelas.';
      this.purchaseFormError.set(message);
      this.feedback.warning('Revise a compra.', message);
      return;
    }
    const { label, total, installments, date } = this.addForm;
    const today = this.toISO(this.todayDate());
    if (date > today) {
      this.purchaseFormError.set('A data da compra não pode ser futura.');
      return;
    }
    this.store
      // Compra de hoje vai sem data: se a fatura de hoje já foi paga, o servidor passa para a próxima.
      .addCardPurchase(id, { label: label.trim(), total, installments, date: date && date !== today ? date : null })
      .subscribe({
        next: () => this.purchaseOpen.set(false),
        error: (err) => this.purchaseFormError.set(this.feedback.errorMessage(err)),
      });
  }

  isPurchaseSaving(): boolean {
    const id = this.selectedCardId();
    return !!id && this.feedback.isPending(`card:purchase:${id}`);
  }

  // ─── Card form drawer (create/edit) ──────────────────────────────────────
  readonly cardFormOpen = signal(false);
  readonly editingCardId = signal<string | null>(null);
  readonly cardFormSaving = signal(false);
  readonly cardFormError = signal<string | null>(null);
  readonly cycleLocked = computed(() => {
    const card = this.cards().find((c) => c.id === this.editingCardId());
    return card?.canChangeCycle === false;
  });
  cardForm: CardForm = this.blankCardForm();

  private blankCardForm(): CardForm {
    return { name: '', brand: 'VISA', last4: '', creditLimit: 0, closeDay: 1, invoiceDue: 10, color: this.palette[0] };
  }

  openNewCard(): void {
    this.cardForm = this.blankCardForm();
    this.cardFormError.set(null);
    this.editingCardId.set(null);
    this.cardFormOpen.set(true);
  }

  openEditCard(c: CreditCard): void {
    this.cardForm = {
      name: c.name,
      brand: (c.brand ?? 'OUTRO') as CardBrand,
      last4: c.last4,
      creditLimit: c.creditLimit ?? 0,
      closeDay: c.closeDay,
      invoiceDue: c.invoiceDue,
      color: c.color,
    };
    this.cardFormError.set(null);
    this.editingCardId.set(c.id);
    this.cardFormOpen.set(true);
  }

  closeCardForm(): void {
    if (this.cardFormSaving()) return;
    this.cardFormOpen.set(false);
    this.cardFormError.set(null);
  }

  saveCardForm(): void {
    if (this.cardFormSaving()) return;
    this.cardFormError.set(null);

    if (!this.cardForm.name.trim()) {
      const message = 'Informe o nome do cartao.';
      this.cardFormError.set(message);
      this.feedback.warning('Revise o cartao.', message);
      return;
    }

    const last4 = this.cardForm.last4.replace(/\D/g, '').slice(0, 4);
    if (last4.length !== 4) {
      const message = 'Informe os 4 digitos finais do cartao.';
      this.cardFormError.set(message);
      this.feedback.warning('Revise o cartao.', message);
      return;
    }

    const invoiceDue = Number(this.cardForm.invoiceDue);
    const closeDay = Number(this.cardForm.closeDay);
    if (!Number.isInteger(invoiceDue) || invoiceDue < 1 || invoiceDue > 31) {
      const message = 'O vencimento precisa ser um dia entre 1 e 31.';
      this.cardFormError.set(message);
      this.feedback.warning('Revise o cartao.', message);
      return;
    }
    if (!Number.isInteger(closeDay) || closeDay < 1 || closeDay > 31) {
      const message = 'O fechamento precisa ser um dia entre 1 e 31.';
      this.cardFormError.set(message);
      this.feedback.warning('Revise o cartao.', message);
      return;
    }

    const id = this.editingCardId();
    const payload: CardPayload = {
      name: this.cardForm.name.trim(),
      color: this.cardForm.color,
      last4,
      brand: this.cardForm.brand,
      creditLimit: this.cardForm.creditLimit > 0 ? this.cardForm.creditLimit : null,
      invoiceDue,
      closeDay,
    };

    this.cardFormSaving.set(true);
    const req = id ? this.store.updateCard(id, payload) : this.store.addCard(payload);
    req.subscribe({
      next: () => {
        this.cardFormSaving.set(false);
        this.cardFormOpen.set(false);
        this.cardFormError.set(null);
      },
      error: (err) => {
        this.cardFormSaving.set(false);
        this.cardFormError.set(this.cardSaveError(err));
      },
    });
  }

  private cardSaveError(error: unknown): string {
    const err = error as { error?: { message?: string; errors?: Record<string, string> } };
    const fe = err.error?.errors;
    if (fe && Object.keys(fe).length > 0)
      return Object.entries(fe)
        .map(([f, m]) => `${f}: ${m}`)
        .join('; ');
    return err.error?.message ?? 'Não foi possível salvar o cartão.';
  }

  async deleteCard(c: CreditCard): Promise<void> {
    if (this.feedback.isPending(`card:delete:${c.id}`)) return;
    const ok = await this.confirm.ask({
      title: 'Excluir cartão?',
      message: `"${c.name}" será removido.`,
      confirmLabel: 'Excluir',
      tone: 'danger',
    });
    if (!ok) return;
    this.store.removeCard(c.id).subscribe({
      next: () => {
        if (this.editingCardId() === c.id) this.closeCardForm();
      },
      error: () => {},
    });
  }

  isCardBusy(cardId: string): boolean {
    return (
      this.feedback.isPending(`card:delete:${cardId}`) ||
      this.feedback.isPending(`card:paid:${cardId}`) ||
      this.feedback.isPending(`card:purchase:${cardId}`)
    );
  }

  periodPreview(): string {
    const close = this.cardForm.closeDay,
      due = this.cardForm.invoiceDue;
    if (!close || !due) return '';
    const now = new Date();
    const closeDate = this.dateInMonth(now.getFullYear(), now.getMonth(), close);
    const prevClose = this.dateInMonth(now.getFullYear(), now.getMonth() - 1, close);
    const startDate = new Date(prevClose.getTime() + 86400000);
    const dueDate = this.dueDateFor(closeDate, close, due);
    return `Compras de ${this.dayStr(startDate)} a ${this.dayStr(closeDate)} caem na fatura de ${this.dayStr(dueDate)}`;
  }

  /** Days remaining until close day (positive = days until next close). */
  daysToClose(c: CreditCard): number {
    const today = this.todayDate();
    let close = this.dateInMonth(today.getFullYear(), today.getMonth(), c.closeDay);
    if (close < today) close = this.dateInMonth(today.getFullYear(), today.getMonth() + 1, c.closeDay);
    return this.diffDays(today, close);
  }

  private todayDate(): Date {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return today;
  }

  private parseISODate(isoDate: string): Date {
    const [year, month, day] = isoDate.split('-').map(Number);
    return new Date(year, month - 1, day);
  }

  private diffDays(start: Date, end: Date): number {
    return Math.round((end.getTime() - start.getTime()) / 86400000);
  }

  private lastDayOf(year: number, monthIndex: number): number {
    return new Date(year, monthIndex + 1, 0).getDate();
  }

  private dateInMonth(year: number, monthIndex: number, day: number): Date {
    return new Date(year, monthIndex, Math.min(day, this.lastDayOf(year, monthIndex)));
  }

  private dueDateFor(close: Date, closeDay: number, invoiceDue: number): Date {
    const dueMonth = invoiceDue <= closeDay ? close.getMonth() + 1 : close.getMonth();
    return this.dateInMonth(close.getFullYear(), dueMonth, invoiceDue);
  }

  private dayStr(date: Date): string {
    return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}`;
  }

  private toISO(date: Date): string {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }
}
