import { Component, computed, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CreditCard, fmtBRL } from '../../../data/finance.data';
import { PaydayOutlook, PaydayTone } from '../../../data/paydays';
import type { FreeUntilIncome } from '../../../services/api/projection-api.service';
import { UpcomingGroup } from '../../../data/timeline-lenses';
import { StoredTransaction } from '../../../services/finance-store.service';
import { CountUpDirective } from '../../../shared/directives/count-up.directive';
import {
  invoiceHeadlines,
  invoiceWhen,
  recentTransactions,
  relativeDayLabel,
  unpaidInvoicesTotal,
} from '../../../data/mobile-home';
import { ddmm } from '../timeline/timeline-frame';

/** O "Livre até o próximo salário" que a Visão já tem (freeView). */
export type MobileFree = FreeUntilIncome & { share: number; daysToIncome: number | null };

const BRAND_LABEL: Record<string, string> = {
  VISA: 'Visa',
  MASTER: 'Mastercard',
  ELO: 'Elo',
  AMEX: 'Amex',
  HIPER: 'Hiper',
};
const MONTH_SHORT = new Intl.DateTimeFormat('pt-BR', { month: 'short' });
const RECENT_LIMIT = 8;
const UPCOMING_COLLAPSED = 4;

/**
 * Visão no celular: o que se consulta na rua — saldo e quanto está livre,
 * faturas dos cartões, o que vence e as últimas movimentações. A análise
 * (linha do tempo, lentes) continua logo abaixo, na própria Visão.
 */
@Component({
  selector: 'app-mobile-home',
  standalone: true,
  imports: [RouterLink, CountUpDirective],
  templateUrl: './mobile-home.component.html',
  styleUrls: ['./mobile-home.css', './mobile-home-cards.css', './mobile-home-lists.css', './mobile-home-proj.css'],
})
export class MobileHomeComponent {
  readonly balance = input<number | null>(null);
  /** null = a primeira resposta do backend ainda não chegou (ou falhou). */
  readonly free = input<MobileFree | null>(null);
  /** null = ainda sem a resposta do backend. */
  readonly outlook = input<PaydayOutlook | null>(null);
  readonly projectionLoading = input(false);
  readonly days = input(30);
  readonly upcoming = input<UpcomingGroup[]>([]);
  readonly cards = input<CreditCard[]>([]);
  readonly transactions = input<StoredTransaction[]>([]);
  readonly today = input.required<string>();
  readonly categoryLabel = input.required<(category: string) => string>();
  readonly categoryTone = input.required<(category: string) => string>();

  readonly edit = output<StoredTransaction>();
  readonly openDate = output<string>();

  readonly fmtBRL = fmtBRL;
  readonly ddmm = ddmm;
  readonly invoiceWhen = invoiceWhen;

  readonly showAllUpcoming = signal(false);

  readonly invoices = computed(() => invoiceHeadlines(this.cards(), this.today()));
  readonly unpaidTotal = computed(() => unpaidInvoicesTotal(this.cards()));
  readonly openTotal = computed(() => this.cards().reduce((sum, card) => sum + (card.openInvoice?.total ?? 0), 0));

  readonly upcomingShown = computed(() =>
    this.showAllUpcoming() ? this.upcoming() : this.upcoming().slice(0, UPCOMING_COLLAPSED),
  );
  readonly upcomingHidden = computed(() => Math.max(0, this.upcoming().length - UPCOMING_COLLAPSED));

  /** Últimas movimentações agrupadas por dia ("Hoje", "Ontem", "ter · 08/12"). */
  readonly recent = computed(() => {
    const today = this.today();
    const groups: { date: string; label: string; items: StoredTransaction[] }[] = [];
    for (const tx of recentTransactions(this.transactions(), today, RECENT_LIMIT)) {
      const last = groups[groups.length - 1];
      if (last?.date === tx.date) last.items.push(tx);
      else groups.push({ date: tx.date, label: relativeDayLabel(tx.date, today), items: [tx] });
    }
    return groups;
  });

  brandLabel(brand: string | null): string {
    return brand ? (BRAND_LABEL[brand] ?? '') : '';
  }

  monthShort(date: string): string {
    return MONTH_SHORT.format(new Date(date + 'T12:00:00')).replace('.', '');
  }

  /** Os próximos quatro dias de pagamento. */
  readonly paydays = computed(() => this.outlook()?.checkpoints.slice(0, 4) ?? []);

  readonly spendingNote = computed(() => {
    const spending = this.outlook()?.spending;
    if (!spending || spending.mode === 'none') return null;
    const daily = fmtBRL(spending.daily ?? 0);
    return spending.mode === 'budget'
      ? `Já desconta o dia a dia pelo teto do Orçamento (${daily} por dia).`
      : `Já desconta o dia a dia no seu ritmo: ${daily} por dia.`;
  });

  toneText(tone: PaydayTone): string {
    return tone === 'short' ? 'Fica negativo' : tone === 'tight' ? 'Apertado' : 'Folga';
  }

  countdown(days: number | null): string {
    if (days === null) return '';
    if (days <= 0) return 'hoje';
    return days === 1 ? 'amanhã' : `em ${days} dias`;
  }

  /** Inicial da descrição, no quadradinho colorido da categoria. */
  initial(label: string): string {
    const match = label.match(/[\p{L}\p{N}]/u);
    return match ? match[0].toUpperCase() : '•';
  }

  txMeta(tx: StoredTransaction): string {
    const parts = [this.categoryLabel()(tx.category)];
    if (tx.cardName) parts.push(tx.cardName);
    if (tx.thirdParty) parts.push('do pai');
    return parts.filter(Boolean).join(' · ');
  }

  upcomingLabel(group: UpcomingGroup): string {
    const [first, ...rest] = group.items;
    if (!first) return '';
    return rest.length ? `${first.label} +${rest.length}` : first.label;
  }
}
