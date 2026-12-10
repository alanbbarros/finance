import {
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
import { CalendarService } from '../../services/calendar.service';
import { CashBalanceApiService } from '../../services/api/cash-balance-api.service';
import { ProjectionApiService } from '../../services/api/projection-api.service';
import { RouterLink } from '@angular/router';
import { FinanceStoreService } from '../../services/finance-store.service';
import { ThemeService } from '../../services/theme.service';
import { ViewportService } from '../../services/viewport.service';
import { MobileHomeComponent } from './mobile-home/mobile-home.component';
import { TopbarComponent } from '../../shared/topbar/topbar.component';
import { TransactionModalComponent } from '../../shared/transaction-modal/transaction-modal.component';
import { TipDirective } from '../../shared/directives/tip.directive';
import { CurrencyInputDirective } from '../../shared/directives/currency-input.directive';
import { ScrollFadeDirective } from '../../shared/directives/scroll-fade.directive';
import {
  CashBalanceReference,
  CashEvent,
  TimelineRange,
  addDays,
  buildCashTimeline,
  buildDayFlow,
  daysBetween,
  isInvoiceDue,
  monthFlowTotals,
  monthRange,
  previousRange,
  rollingRange,
} from '../../data/cash-timeline';
import {
  Commitment,
  Lens,
  cardLanes,
  cardPurchases,
  commitments,
  invoiceCycle,
  spendingItems,
  spendingSeries,
  upcomingPayments,
  UpcomingGroup,
} from '../../data/timeline-lenses';
import { CountUpDirective } from '../../shared/directives/count-up.directive';
import { DayFlowPanelComponent, DayJump, SlideDirection } from './day-flow-panel.component';
import { DayLensPanelComponent } from './day-lens-panel.component';
import { CaixaChartComponent } from './timeline/caixa-chart.component';
import { GastosChartComponent } from './timeline/gastos-chart.component';
import { CompromissosChartComponent } from './timeline/compromissos-chart.component';
import { CartoesChartComponent } from './timeline/cartoes-chart.component';
import { ddmm } from './timeline/timeline-frame';
import { CategoryKey, buildCalendarCells, categoryDotKind, fmtBRL, fmtBRLshort } from '../../data/finance.data';
import { projectedInvoiceTransactions } from '../../data/projections';
import { INITIAL_PROJECTION_STATE, horizonFor, trackProjection } from './projection-state';
import {
  ConfirmationNotice,
  confirmPending,
  confirmationNotices,
  incomeTipFor,
  withSignOf,
} from './pending-confirmations';
import { UiFeedbackService } from '../../services/ui-feedback.service';

type View = 'timeline' | 'calendar';
type CalMode = 'heatmap' | 'saldo' | 'compromissos';
type PeriodMode = 'month' | 'rolling';

const CALENDAR_MODES: { id: CalMode; label: string }[] = [
  { id: 'heatmap', label: 'Heatmap' },
  { id: 'saldo', label: 'Saldo' },
  { id: 'compromissos', label: 'Compromissos' },
];

export const LENSES: { id: Lens; label: string; hint: string; key: string }[] = [
  {
    id: 'caixa',
    label: 'Caixa',
    key: '1',
    hint: 'Saldo da conta, entradas e saídas — e as compras no cartão no dia em que foram feitas',
  },
  {
    id: 'gastos',
    label: 'Gastos',
    key: '2',
    hint: 'Tudo o que você consumiu em cada dia, na conta ou no cartão, por categoria',
  },
  {
    id: 'compromissos',
    label: 'Compromissos',
    key: '3',
    hint: 'Vencimentos, contas fixas, parcelas e salários, com a situação de cada um',
  },
  {
    id: 'cartoes',
    label: 'Cartões',
    key: '4',
    hint: 'O ciclo de cada cartão: compras, fechamento, vencimento e a fatura crescendo',
  },
];

const ROLLING_DAYS = 30;

export interface Kpi {
  id: string;
  label: string;
  value?: number | null;
  sign?: boolean;
  text?: string;
  hint?: string;
  tone?: 'income' | 'expense' | 'invoice' | 'warn' | 'card';
  color?: string;
}

export interface LedgerRow {
  id: string;
  label: string;
  category: string | null;
  tag: { text: string; color?: string | null } | null;
  status: { label: string; tone: 'done' | 'pending' | 'late' | 'info' } | null;
  amount: number;
  kind: 'income' | 'expense' | 'invoice' | 'card';
  muted?: boolean;
  filters: string[];
}

export interface LedgerDay {
  day: number;
  date: string;
  isToday: boolean;
  isPlanned: boolean;
  isReference: boolean;
  rows: LedgerRow[];
  net: number;
  summary: { value: number | null; text?: string; caption: string; neg?: boolean };
}

const WEEKDAY = new Intl.DateTimeFormat('pt-BR', { weekday: 'short' });
const LONG_DATE = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
const SHORT_MONTH = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short' });
const MONTH_NAME = new Intl.DateTimeFormat('pt-BR', { month: 'short' });

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [
    FormsModule,
    CurrencyInputDirective,
    TopbarComponent,
    TransactionModalComponent,
    CountUpDirective,
    TipDirective,
    ScrollFadeDirective,
    RouterLink,
    DayFlowPanelComponent,
    DayLensPanelComponent,
    CaixaChartComponent,
    GastosChartComponent,
    CompromissosChartComponent,
    CartoesChartComponent,
    MobileHomeComponent,
  ],
  templateUrl: './dashboard.component.html',
  styleUrls: [
    './dashboard.component.css',
    './dashboard-now.css',
    './dashboard-horizon.css',
    './dashboard-card.css',
    './dashboard-legend.css',
    './dashboard-activity.css',
    './dashboard-mobile.css',
  ],
})
export class DashboardComponent {
  private readonly store = inject(FinanceStoreService);
  private readonly balanceApi = inject(CashBalanceApiService);
  private readonly projectionApi = inject(ProjectionApiService);
  private readonly feedback = inject(UiFeedbackService);
  private readonly destroyRef = inject(DestroyRef);
  readonly calendar = inject(CalendarService);
  readonly density = inject(ThemeService).density;
  /** Celular: a Visão abre com saldo, faturas e movimentações; a análise vem depois. */
  readonly phone = inject(ViewportService).isPhone;
  readonly cards = this.store.cards;
  readonly transactions = this.store.transactions;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly monthLabel = this.calendar.monthLabel;
  readonly today = this.calendar.today();
  readonly weekdays = ['SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB', 'DOM'];
  readonly calendarModes = CALENDAR_MODES;
  readonly lenses = LENSES;

  readonly view = signal<View>('timeline');
  readonly calMode = signal<CalMode>('heatmap');
  readonly lens = signal<Lens>('caixa');
  readonly periodMode = signal<PeriodMode>('month');
  /** How far ahead "comprometido" looks, in days. */
  readonly committedDays = signal<30 | 60 | 90>(30);
  readonly COMMITTED_OPTIONS = [30, 60, 90] as const;
  private readonly selectedDate = signal<string | null>(null);
  readonly hoveredDay = signal<number | null>(null);
  private readonly direction = signal<{ dir: SlideDirection; key: string }>({ dir: 'none', key: '' });
  private readonly ledgerFilterId = signal('all');

  readonly reference = signal<CashBalanceReference | null>(null);
  private readonly loadingReference = signal(true);
  readonly referenceUnavailable = signal(false);
  readonly loading = computed(() => this.store.loading() || this.loadingReference());

  // ─── Period ─────────────────────────────────────────────────────────────

  readonly isRolling = computed(() => this.view() === 'timeline' && this.periodMode() === 'rolling');

  readonly range = computed<TimelineRange>(() =>
    this.isRolling() ? rollingRange(this.today, ROLLING_DAYS) : monthRange(this.calendar.selectedMonth()),
  );

  readonly rangeKey = computed(() => `${this.range().start}:${this.range().end}`);

  readonly periodLabel = computed(() => {
    if (!this.isRolling()) return this.monthLabel();
    const { start, end } = this.range();
    const fmt = (iso: string) => SHORT_MONTH.format(new Date(iso + 'T12:00:00')).replace('.', '');
    return `${fmt(start)} → ${fmt(end)}`;
  });

  readonly periodWord = computed(() => (this.isRolling() ? 'período' : 'mês'));

  readonly atToday = computed(() => {
    const todayIndex = this.cashTimeline().days.findIndex((day) => day.isToday) + 1;
    return todayIndex > 0 && this.selectedDay() === todayIndex;
  });

  // ─── Data ───────────────────────────────────────────────────────────────

  private readonly events = computed<CashEvent[]>(() => [
    ...this.store.transactions(),
    ...projectedInvoiceTransactions(this.store.cards(), this.today, this.store.transactions()),
  ]);

  readonly cashTimeline = computed(() => buildCashTimeline(this.events(), this.range(), this.today, this.reference()));

  readonly purchases = computed(() => cardPurchases(this.events(), this.store.cards(), this.range()));

  readonly spend = computed(() =>
    spendingSeries(spendingItems(this.events(), this.store.debts(), this.range()), this.range(), this.today),
  );

  readonly previousSpend = computed(() => {
    const range = previousRange(this.range());
    return {
      range,
      series: spendingSeries(spendingItems(this.events(), this.store.debts(), range), range, this.today),
    };
  });

  readonly commitments = computed(() => commitments(this.events(), this.store.debts(), this.range(), this.today));

  readonly cardLanes = computed(() => cardLanes(this.store.cards(), this.events(), this.range(), this.today));

  /** Every date with something to pay within the chosen "comprometido" horizon. */
  readonly upcoming = computed(() =>
    upcomingPayments(this.events(), this.store.debts(), this.today, this.committedDays(), Infinity),
  );

  /** "Agora": balance today and what is due in the chosen horizon, independent of the period on screen. */
  readonly now = computed(() => {
    const days = this.committedDays();
    const window = buildCashTimeline(this.events(), rollingRange(this.today, days), this.today, this.reference());
    const first = window.days[0];
    const last = window.days[window.days.length - 1];
    const groups = this.upcoming();
    const round = (value: number) => Math.round(value * 100) / 100;
    const committed = round(-groups.reduce((sum, group) => sum + group.total, 0));
    const balance = first.balance;
    // Today's money already spoken for: what is due from the account in the window.
    const free = balance === null ? null : round(balance - committed);
    const share = balance === null ? null : balance > 0 ? Math.min(1, committed / balance) : committed > 0 ? 1 : 0;
    const endBalance = last.balanceWithScheduled;
    return {
      balance,
      endBalance,
      endDate: last.date,
      committed,
      free,
      share,
      payments: groups.reduce((sum, group) => sum + group.items.length, 0),
      dates: groups.length,
      // Only worth showing when incomes in the window move it away from "livre".
      showProjected: endBalance !== null && free !== null && Math.abs(endBalance - free) >= 0.01,
    };
  });

  /** "Tentar novamente" do aviso: pede a mesma janela de novo. */
  private readonly projectionRetry = signal(0);

  /**
   * Pede a projeção de novo quando a janela muda ou quando os dados do store
   * mudam (lançamento salvo, fatura paga...). Objeto novo a cada vez, para
   * recarregar mesmo com a mesma janela. O saldo-base do front fica de fora:
   * o backend lê o dele, e esta tela não grava saldo-base (só lê).
   */
  private readonly projectionRequest = computed(() => {
    if (this.store.loading()) return null;
    this.store.transactions();
    this.store.cards();
    this.store.debts();
    this.projectionRetry();
    return { days: this.committedDays() };
  });

  /** Saldo, livre até o próximo dinheiro e projeção da janela, calculados no backend. */
  private readonly projectionState = toSignal(
    toObservable(this.projectionRequest).pipe(
      filter((request): request is { days: 30 | 60 | 90 } => request !== null),
      map(({ days }) => days),
      trackProjection((days) => this.projectionApi.get(days)),
    ),
    { initialValue: INITIAL_PROJECTION_STATE },
  );

  private readonly projectionData = computed(() => this.projectionState().data);

  /** O último pedido falhou: a tela segue com a resposta anterior e avisa. */
  readonly projectionFailed = computed(() => this.projectionState().failed);

  /** Pedido em curso: Livre e Projeção guardam o lugar em vez de pular quando a resposta chega. */
  readonly projectionLoading = computed(() => this.projectionState().loading);

  /**
   * Saldo de hoje mostrado junto do Livre e da Projeção: o da mesma resposta
   * do backend, para os três baterem mesmo se o saldo-base do front não
   * carregou ou se o dia virou com o app aberto (o "hoje" do front fica
   * congelado na abertura). O do front só aparece até a primeira resposta.
   */
  readonly balanceToday = computed(() => {
    const data = this.projectionData();
    return data ? data.balance : this.now().balance;
  });

  /** "Posso gastar agora?": saldo de hoje menos o que vence até o próximo dinheiro entrar. */
  readonly freeView = computed(() => {
    const data = this.projectionData();
    if (!data) return null;
    const free = data.freeUntilIncome;
    const balance = data.balance;
    return {
      ...free,
      share: balance !== null && balance > 0 ? Math.min(1, free.dueBefore / balance) : 1,
      daysToIncome: free.incomeDate ? daysBetween(data.today, free.incomeDate) : null,
    };
  });

  /** "Como vou estar em 30/60/90 dias?": saldo + entradas − contas − gasto previsto pelo orçamento. */
  readonly projection = computed(() => horizonFor(this.projectionState(), this.committedDays()));

  /** Dica de "Salários": explica a entrada atrasada que a projeção conta como a receber. */
  readonly incomeTip = computed(() => {
    const proj = this.projection();
    return proj ? incomeTipFor(proj) : '';
  });

  /** "A confirmar": atrasados ainda não marcados como feitos, um aviso por lançamento. */
  readonly confirmations = computed(() => {
    const done = new Set(
      this.store
        .transactions()
        .filter((tx) => tx.status === 'done')
        .map((tx) => tx.id),
    );
    return confirmationNotices(this.projectionData()?.pendingConfirmations, done);
  });

  /** Celular: um aviso por vez, para o saldo continuar na primeira tela. */
  readonly allConfirmations = signal(false);
  readonly shownConfirmations = computed(() =>
    this.phone() && !this.allConfirmations() ? this.confirmations().slice(0, 1) : this.confirmations(),
  );

  /** Aviso em que se está informando outro valor (sempre positivo; o sinal vem do lançamento). */
  readonly amountEdit = signal<{ id: string; value: number } | null>(null);
  private readonly amountInput = viewChild<ElementRef<HTMLInputElement>>('amountInput');

  /** Detalhe do gasto previsto, mês a mês, para o tooltip. */
  readonly spendingTip = computed(() =>
    (this.projection()?.spendingMonths ?? [])
      .map((m) => {
        const name = MONTH_NAME.format(new Date(m.month + '-15T12:00:00')).replace('.', '');
        const pct = Math.round(m.share * 100);
        const spent = m.spent > 0 ? `, já gastou ${fmtBRL(m.spent)}` : '';
        const borrowed = m.borrowed ? ' (teto copiado de outro mês)' : '';
        return `${name}: ${fmtBRL(m.forecast)} — teto ${fmtBRL(m.ceiling)}${spent}, ${pct}% do mês na janela${borrowed}`;
      })
      .join(' · '),
  );

  // ─── Selection ──────────────────────────────────────────────────────────

  private readonly activeDays = computed(() => {
    const days = this.cashTimeline().days;
    const active = new Set<number>();
    switch (this.lens()) {
      case 'caixa':
        days.forEach((day) => {
          if (day.events.length) active.add(day.day);
        });
        this.purchases().forEach((p) => active.add(p.index));
        break;
      case 'gastos':
        this.spend().days.forEach((day) => {
          if (day.total) active.add(day.index);
        });
        break;
      case 'compromissos':
        this.commitments().forEach((item) => active.add(daysBetween(this.range().start, item.date) + 1));
        break;
      case 'cartoes':
        for (const lane of this.cardLanes()) {
          lane.purchases.forEach((p) => active.add(p.index));
          lane.closes.forEach((c) => active.add(c.index));
          lane.dues.forEach((d) => active.add(d.index));
        }
        break;
    }
    return active;
  });

  readonly selectedDay = computed(() => {
    const days = this.cashTimeline().days;
    const date = this.selectedDate();
    const found = date ? days.findIndex((day) => day.date === date) : -1;
    if (found >= 0) return found + 1;
    const today = days.findIndex((day) => day.isToday);
    if (today >= 0) return today + 1;
    const firstActive = days.find((day) => day.events.length);
    return firstActive?.day ?? 1;
  });

  readonly selectedDayData = computed(() => this.cashTimeline().days[this.selectedDay() - 1]);
  readonly dayCount = computed(() => this.cashTimeline().days.length);

  readonly dayFlow = computed(() => buildDayFlow(this.selectedDayData(), this.today, this.reference()));

  readonly panelDirection = computed<SlideDirection>(() =>
    this.direction().key === this.rangeKey() ? this.direction().dir : 'none',
  );

  readonly previousActive = computed(() => this.jump(-1));
  readonly nextActive = computed(() => this.jump(1));

  readonly dayPurchases = computed(() => this.purchases().filter((p) => p.index === this.selectedDay()));
  readonly daySpend = computed(() => this.spend().days[this.selectedDay() - 1] ?? null);
  readonly dayCommitments = computed(() => {
    const date = this.selectedDayData().date;
    return this.commitments().filter((item) => item.date === date);
  });

  // ─── Calendar (month only) ──────────────────────────────────────────────

  readonly cells = computed(() => {
    const { days } = this.cashTimeline();
    return buildCalendarCells(
      this.selectedDay(),
      days.flatMap((day) => day.events),
      this.calendar.selectedMonth(),
      this.calendar.todayDay(),
      (day) => days[day - 1]?.balance ?? null,
    );
  });

  // ─── KPIs per lens ──────────────────────────────────────────────────────

  readonly monthTotals = computed(() => monthFlowTotals(this.cashTimeline().days));

  readonly kpis = computed<Kpi[]>(() => {
    const word = this.periodWord();
    switch (this.lens()) {
      case 'caixa': {
        const totals = this.monthTotals();
        const { days, openingBalance } = this.cashTimeline();
        const last = days[days.length - 1];
        const cardTotal = this.purchases().reduce((sum, p) => sum + p.amount, 0);
        const kpis: Kpi[] = [
          {
            id: 'open',
            label: `Saldo no início do ${word}`,
            value: openingBalance,
            hint:
              openingBalance === null
                ? 'Antes do saldo-base'
                : days[0].isReference
                  ? `Saldo-base de ${ddmm(days[0].date)}`
                  : `Em ${ddmm(days[0].date)}`,
          },
          {
            id: 'in',
            label: 'Entradas',
            value: totals.income,
            sign: true,
            tone: 'income',
            hint: totals.pendingIncome
              ? `${fmtBRL(totals.pendingIncome)} a receber`
              : totals.income
                ? 'Tudo recebido'
                : 'Nenhuma entrada',
          },
          {
            id: 'out',
            label: 'Saídas',
            value: totals.expense,
            sign: true,
            tone: 'expense',
            hint: totals.pendingExpense
              ? `${fmtBRL(-totals.pendingExpense)} a pagar`
              : totals.expense
                ? 'Tudo pago'
                : 'Nenhuma saída',
          },
          {
            id: 'end',
            label: `Saldo no fim do ${word}`,
            value: last.balanceWithScheduled,
            hint: `Resultado ${fmtBRL(totals.net, { sign: true })} · inclui agendados`,
          },
        ];
        if (cardTotal) {
          kpis.push({
            id: 'card',
            label: 'Compras no cartão',
            value: -cardTotal,
            tone: 'card',
            hint: `${this.purchases().length} ${this.purchases().length === 1 ? 'compra' : 'compras'} · vão para as faturas`,
          });
        }
        return kpis;
      }
      case 'gastos': {
        const spend = this.spend();
        const prev = this.previousSpend();
        const elapsed = Math.min(spend.days.length, Math.max(0, daysBetween(this.range().start, this.today) + 1));
        const prevSame = elapsed
          ? (prev.series.days[Math.min(elapsed, prev.series.days.length) - 1]?.cumulative ?? 0)
          : prev.series.total;
        const cmpBase = elapsed ? (spend.days[elapsed - 1]?.cumulative ?? 0) : spend.total;
        const diff = prevSame ? ((cmpBase - prevSame) / prevSame) * 100 : null;
        const top = spend.categories[0];
        return [
          {
            id: 'spent',
            label: `Gasto no ${word}`,
            value: -spend.total,
            tone: 'expense',
            hint: spend.pending
              ? `${fmtBRL(spend.realized)} feito · ${fmtBRL(spend.pending)} agendado`
              : `${this.spend().days.filter((d) => d.total).length} dias com gasto`,
          },
          {
            id: 'avg',
            label: 'Média por dia',
            value: spend.dailyAverage === null ? null : -spend.dailyAverage,
            hint:
              spend.dailyAverage === null
                ? 'O período ainda não começou'
                : elapsed === 1
                  ? 'Só o dia de hoje até agora'
                  : `Nos ${elapsed} dias que já passaram`,
          },
          {
            id: 'peak',
            label: 'Dia mais caro',
            value: spend.peak ? -spend.peak.total : null,
            hint: spend.peak
              ? `${ddmm(spend.peak.date)} · ${spend.peak.items.length} ${spend.peak.items.length === 1 ? 'compra' : 'compras'}`
              : 'Sem gastos',
          },
          {
            id: 'cmp',
            label: this.isRolling() ? 'vs. 30 dias anteriores' : 'vs. mês anterior',
            text: diff === null ? '—' : `${diff > 0 ? '+' : ''}${Math.round(diff)}%`,
            tone: diff === null ? undefined : diff > 0 ? 'expense' : 'income',
            hint: prevSame ? `${fmtBRL(prevSame)} no mesmo ponto` : 'Sem gastos para comparar',
          },
          {
            id: 'top',
            label: 'Maior categoria',
            text: top ? this.catLabel(top.category) : '—',
            hint: top
              ? `${fmtBRL(top.amount)} · ${Math.round((top.amount / (spend.total || 1)) * 100)}% do total`
              : 'Sem gastos',
          },
        ];
      }
      case 'compromissos': {
        const list = this.commitments();
        const sum = (items: Commitment[]) => Math.round(items.reduce((s, i) => s + i.amount, 0) * 100) / 100;
        const payable = list.filter((i) => i.amount < 0 && (i.status === 'pending' || i.status === 'projected'));
        const paid = list.filter((i) => i.amount < 0 && i.status === 'paid');
        // Overdue bills matter even when they fall before the period on screen.
        const late =
          this.range().end >= this.today
            ? (this.upcoming().find((group) => group.late)?.items ?? [])
            : list.filter((i) => i.amount < 0 && i.status === 'late');
        const incoming = list.filter((i) => i.amount > 0 && i.status !== 'paid');
        const next = list.find(
          (i) => i.amount < 0 && i.date >= this.today && i.status !== 'paid' && i.status !== 'info',
        );
        return [
          {
            id: 'due',
            label: 'A pagar',
            value: sum(payable),
            tone: 'expense',
            hint: `${payable.length} ${payable.length === 1 ? 'compromisso' : 'compromissos'}`,
          },
          {
            id: 'paid',
            label: 'Já pago',
            value: sum(paid),
            hint: `${paid.length} ${paid.length === 1 ? 'pago' : 'pagos'} no ${word}`,
          },
          {
            id: 'late',
            label: 'Em atraso',
            value: sum(late),
            tone: late.length ? 'warn' : undefined,
            hint: late.length
              ? `${late.length === 1 ? late[0].label : late.length + ' contas'} · desde ${ddmm(late.map((i) => i.date).sort()[0])}`
              : 'Nada atrasado',
          },
          {
            id: 'in',
            label: 'A receber',
            value: sum(incoming),
            sign: true,
            tone: 'income',
            hint: `${incoming.length} ${incoming.length === 1 ? 'entrada prevista' : 'entradas previstas'}`,
          },
          {
            id: 'next',
            label: 'Próximo vencimento',
            text: next ? ddmm(next.date) : '—',
            hint: next
              ? `${next.label} · ${this.countdown(daysBetween(this.today, next.date))}`
              : 'Nada pendente no período',
          },
        ];
      }
      case 'cartoes': {
        const lanes = this.cardLanes();
        const purchases = lanes.flatMap((lane) => lane.purchases);
        const total = purchases.reduce((s, p) => s + p.amount, 0);
        const dues = lanes.flatMap((lane) => lane.dues.map((due) => ({ ...due, card: lane.card })));
        const nextClose = lanes
          .flatMap((lane) => lane.closes.map((c) => ({ ...c, card: lane.card })))
          .filter((c) => c.date >= this.today)
          .sort((a, b) => a.date.localeCompare(b.date));
        const nextDue = dues
          .filter((d) => d.date >= this.today && d.status !== 'paid')
          .sort((a, b) => a.date.localeCompare(b.date));
        const closeDate = nextClose[0]?.date;
        const dueDate = nextDue[0]?.date;
        const best = lanes
          .flatMap((lane) => lane.bestDays.map((day) => ({ day, card: lane.card })))
          .map((item) => ({ ...item, date: addDays(this.range().start, item.day - 1) }))
          .filter((item) => item.date >= this.today)
          .sort((a, b) => a.date.localeCompare(b.date))[0];
        return [
          {
            id: 'buys',
            label: `Compras no ${word}`,
            value: -total,
            tone: 'card',
            hint: `${purchases.length} ${purchases.length === 1 ? 'compra' : 'compras'} em ${lanes.filter((l) => l.purchases.length).length} ${lanes.filter((l) => l.purchases.length).length === 1 ? 'cartão' : 'cartões'}`,
          },
          {
            id: 'dues',
            label: `Faturas que vencem no ${word}`,
            value: -dues.reduce((s, d) => s + d.amount, 0),
            tone: 'invoice',
            hint: `${dues.length} ${dues.length === 1 ? 'fatura' : 'faturas'}`,
          },
          {
            id: 'close',
            label: 'Próximo fechamento',
            text: closeDate ? ddmm(closeDate) : '—',
            hint: closeDate
              ? nextClose
                  .filter((c) => c.date === closeDate)
                  .map((c) => c.card.name)
                  .join(', ')
              : 'Fora do período',
          },
          {
            id: 'due',
            label: 'Próximo vencimento',
            text: dueDate ? ddmm(dueDate) : '—',
            hint: dueDate
              ? `${fmtBRL(-nextDue.filter((d) => d.date === dueDate).reduce((s, d) => s + d.amount, 0))} · ${this.countdown(daysBetween(this.today, dueDate))}`
              : 'Fora do período',
          },
          {
            id: 'best',
            label: 'Melhor dia de compra',
            text: best ? ddmm(best.date) : '—',
            hint: best
              ? `${best.card.name} · só paga em ${daysBetween(best.date, invoiceCycle(best.card, best.date).dueDate)} dias`
              : 'Sem fechamento à frente',
          },
        ];
      }
    }
  });

  // ─── Ledger per lens ────────────────────────────────────────────────────

  readonly ledgerFilters = computed(() => {
    switch (this.lens()) {
      case 'caixa':
        return [
          { id: 'all', label: 'Tudo' },
          { id: 'income', label: 'Entradas' },
          { id: 'expense', label: 'Saídas' },
          { id: 'card', label: 'Cartão' },
        ];
      case 'gastos':
        return [
          { id: 'all', label: 'Tudo' },
          { id: 'conta', label: 'Conta' },
          { id: 'cartao', label: 'Cartão' },
        ];
      case 'compromissos':
        return [
          { id: 'all', label: 'Tudo' },
          { id: 'due', label: 'A pagar' },
          { id: 'paid', label: 'Pagos' },
          { id: 'income', label: 'Entradas' },
        ];
      case 'cartoes':
        return [
          { id: 'all', label: 'Todos' },
          ...this.cardLanes()
            .filter((lane) => lane.purchases.length)
            .map((lane) => ({ id: lane.card.id, label: lane.card.name })),
        ];
    }
  });

  readonly ledgerFilter = computed(() => {
    const id = this.ledgerFilterId();
    return this.ledgerFilters().some((filter) => filter.id === id) ? id : 'all';
  });

  readonly ledgerMeta = computed(() => {
    switch (this.lens()) {
      case 'caixa':
        return {
          title: `Movimentações do ${this.periodWord()}`,
          summary: 'Saldo do dia',
          empty: 'Sem movimentações neste período.',
        };
      case 'gastos':
        return { title: 'Gastos, dia a dia', summary: 'Acumulado', empty: 'Nenhum gasto neste período.' };
      case 'compromissos':
        return { title: 'Agenda de compromissos', summary: 'Prazo', empty: 'Nenhum compromisso neste período.' };
      case 'cartoes':
        return {
          title: 'Compras no cartão',
          summary: 'Total do dia',
          empty: 'Nenhuma compra no cartão neste período.',
        };
    }
  });

  readonly ledgerDays = computed<LedgerDay[]>(() => {
    const days = this.cashTimeline().days;
    const rowsByDay = new Map<number, LedgerRow[]>();
    const push = (index: number, row: LedgerRow) => {
      const list = rowsByDay.get(index) ?? [];
      list.push(row);
      rowsByDay.set(index, list);
    };
    const lens = this.lens();

    if (lens === 'caixa') {
      for (const day of days) {
        for (const event of day.events) {
          const kind =
            isInvoiceDue(event) || event.type === 'invoice_payment'
              ? 'invoice'
              : event.amount > 0
                ? 'income'
                : 'expense';
          push(day.day, {
            id: event.id,
            label: event.label,
            category: event.category,
            kind,
            tag: event.cardName ? { text: event.cardName, color: event.cardColor } : { text: 'Conta' },
            status: this.statusOf(event),
            amount: event.amount,
            filters: ['all', event.amount > 0 ? 'income' : 'expense'],
          });
        }
      }
      for (const p of this.purchases()) {
        push(p.index, {
          id: p.id,
          label: p.label,
          category: p.category,
          kind: 'card',
          muted: true,
          tag: { text: `${p.cardName} · fatura ${ddmm(p.dueDate)}`, color: p.cardColor },
          status: { label: p.thirdParty ? 'Do acerto' : 'Fora do saldo', tone: 'info' },
          amount: -p.amount,
          filters: ['all', 'card'],
        });
      }
    } else if (lens === 'gastos') {
      for (const day of this.spend().days) {
        for (const item of day.items) {
          push(day.index, {
            id: item.id,
            label: item.label,
            category: item.category,
            kind: item.via === 'cartao' ? 'card' : 'expense',
            tag: item.via === 'cartao' ? { text: item.cardName ?? 'Cartão', color: item.cardColor } : { text: 'Conta' },
            status: item.pending
              ? { label: item.fixed ? 'Fixo · agendado' : 'Agendado', tone: 'pending' }
              : item.fixed
                ? { label: 'Fixo', tone: 'info' }
                : null,
            amount: -item.amount,
            filters: ['all', item.via],
          });
        }
      }
    } else if (lens === 'compromissos') {
      for (const item of this.commitments()) {
        const index = daysBetween(this.range().start, item.date) + 1;
        push(index, {
          id: item.id,
          label: item.label,
          category: item.event?.category ?? null,
          kind: item.kind === 'invoice' ? 'invoice' : item.amount > 0 ? 'income' : 'expense',
          tag: { text: VIA_LABEL[item.via], color: item.color },
          status: COMMITMENT_STATUS[item.status],
          amount: item.amount,
          muted: item.status === 'info',
          filters: [
            'all',
            item.amount > 0 ? 'income' : item.status === 'paid' ? 'paid' : item.status === 'info' ? 'info' : 'due',
          ],
        });
      }
    } else {
      for (const lane of this.cardLanes()) {
        for (const p of lane.purchases) {
          push(p.index, {
            id: p.id,
            label: p.label,
            category: p.category,
            kind: 'card',
            tag: { text: `${p.cardName} · fatura ${ddmm(p.dueDate)}`, color: p.cardColor },
            status: p.projected
              ? { label: 'Previsto', tone: 'pending' }
              : p.pending
                ? { label: 'Agendado', tone: 'pending' }
                : p.thirdParty
                  ? { label: 'Do acerto', tone: 'info' }
                  : null,
            amount: -p.amount,
            filters: ['all', lane.card.id],
          });
        }
      }
    }

    const filter = this.ledgerFilter();
    const out: LedgerDay[] = [];
    for (const day of days) {
      const rows = (rowsByDay.get(day.day) ?? []).filter((row) => row.filters.includes(filter));
      const showEmpty = lens === 'caixa' && filter === 'all' && (day.isToday || day.isReference);
      if (!rows.length && !showEmpty) continue;
      const net = rows.reduce((sum, row) => sum + (row.muted ? 0 : row.amount), 0);
      out.push({
        day: day.day,
        date: day.date,
        isToday: day.isToday,
        isPlanned: day.isPlanned,
        isReference: day.isReference,
        rows,
        net,
        summary: this.ledgerSummary(day.day, rows),
      });
    }
    return out;
  });

  constructor() {
    this.loadReference();
    effect(() => this.amountInput()?.nativeElement.focus());
  }

  retryProjection(): void {
    this.projectionRetry.update((n) => n + 1);
  }

  /** "Recebi"/"Paguei" do aviso "A confirmar": marca como feito e recarrega a projeção. */
  markConfirmed(id: string, amount?: number): void {
    if (this.isConfirming(id)) return;
    confirmPending(
      id,
      {
        markDone: (txId, value) => this.store.markDone(txId, value),
        reload: () => {
          if (this.amountEdit()?.id === id) this.amountEdit.set(null);
          this.retryProjection();
        },
      },
      amount,
    );
  }

  /** "Outro valor": abre o campo já com o valor previsto. */
  editAmount(notice: ConfirmationNotice): void {
    this.amountEdit.set({ id: notice.id, value: Math.abs(notice.amount) });
  }

  confirmAmount(notice: ConfirmationNotice): void {
    const edit = this.amountEdit();
    if (edit?.id !== notice.id || !edit.value) return;
    this.markConfirmed(notice.id, withSignOf(notice.amount, edit.value));
  }

  isConfirming(id: string): boolean {
    return this.feedback.isPending(`transaction:done:${id}`);
  }

  loadReference(): void {
    this.loadingReference.set(true);
    this.referenceUnavailable.set(false);
    this.balanceApi
      .get()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (reference) => {
          this.reference.set(reference);
          this.loadingReference.set(false);
        },
        error: () => {
          this.referenceUnavailable.set(true);
          this.loadingReference.set(false);
        },
      });
  }

  // ─── Actions ────────────────────────────────────────────────────────────

  selectDay(day: number | null): void {
    if (day === null) return;
    const days = this.cashTimeline().days;
    const target = Math.min(days.length, Math.max(1, day));
    const current = this.selectedDay();
    if (target === current) return;
    this.direction.set({ dir: target > current ? 'next' : 'prev', key: this.rangeKey() });
    this.selectedDate.set(days[target - 1].date);
  }

  setLens(lens: Lens): void {
    this.lens.set(lens);
    this.hoveredDay.set(null);
  }

  setLedgerFilter(id: string): void {
    this.ledgerFilterId.set(id);
  }

  stepMonth(delta: 1 | -1): void {
    if (this.isRolling()) {
      this.periodMode.set('month');
      this.calendar.selectedMonth.set(this.today.slice(0, 7));
    }
    if (delta > 0) this.calendar.nextMonth();
    else this.calendar.prevMonth();
  }

  toggleRolling(): void {
    if (this.isRolling()) {
      this.periodMode.set('month');
      return;
    }
    this.view.set('timeline');
    this.periodMode.set('rolling');
    this.calendar.selectedMonth.set(this.today.slice(0, 7));
  }

  goToday(): void {
    if (!this.isRolling()) this.calendar.selectedMonth.set(this.today.slice(0, 7));
    this.direction.set({ dir: 'none', key: '' });
    this.selectedDate.set(this.today);
  }

  /** From the "próximos pagamentos" strip: bring the timeline to that day. */
  goToDate(date: string): void {
    const { start, end } = this.range();
    if (date < start || date > end) {
      const rolling = rollingRange(this.today, ROLLING_DAYS);
      if (this.view() === 'timeline' && date >= rolling.start && date <= rolling.end) {
        this.periodMode.set('rolling');
      } else {
        this.periodMode.set('month');
        this.calendar.selectedMonth.set(date.slice(0, 7));
      }
    }
    if (this.lens() === 'gastos') this.lens.set('compromissos');
    this.direction.set({ dir: 'none', key: '' });
    this.selectedDate.set(date);
  }

  /** Celular: abre o dia na linha do tempo e rola até ele na lista do período. */
  openDateOnPhone(date: string): void {
    this.goToDate(date);
    setTimeout(() => {
      const root = this.host.nativeElement;
      const target = root.querySelector('.cash-ledger-day.is-selected') ?? root.querySelector('.tl-card');
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
  }

  /** ← / → walk through the days, 1–4 switch lenses — anywhere on the page, unless the user is typing. */
  @HostListener('document:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('input, textarea, select, [contenteditable="true"], .modal-backdrop')) return;
    if (document.querySelector('.modal-backdrop')) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      this.selectDay(this.selectedDay() + (event.key === 'ArrowRight' ? 1 : -1));
      return;
    }
    const lens = this.view() === 'timeline' ? LENSES.find((item) => item.key === event.key) : undefined;
    if (lens) {
      event.preventDefault();
      this.setLens(lens.id);
    }
  }

  private jump(step: 1 | -1): DayJump | null {
    const days = this.cashTimeline().days;
    const active = this.activeDays();
    for (let index = this.selectedDay() + step; index >= 1 && index <= days.length; index += step) {
      if (!active.has(index)) continue;
      const day = days[index - 1];
      return { day: index, date: day.date, label: this.jumpLabel(index) };
    }
    return null;
  }

  private jumpLabel(index: number): string {
    const date = this.cashTimeline().days[index - 1].date;
    const labels: string[] = (() => {
      switch (this.lens()) {
        case 'gastos':
          return this.spend().days[index - 1].items.map((i) => i.label);
        case 'compromissos':
          return this.commitments()
            .filter((i) => i.date === date)
            .map((i) => i.label);
        case 'cartoes':
          return this.purchases()
            .filter((p) => p.index === index)
            .map((p) => p.label);
        default:
          return [
            ...this.cashTimeline().days[index - 1].events.map((e) => e.label),
            ...this.purchases()
              .filter((p) => p.index === index)
              .map((p) => p.label),
          ];
      }
    })();
    if (!labels.length && this.lens() === 'cartoes') {
      const lane = this.cardLanes().find(
        (l) => l.closes.some((c) => c.index === index) || l.dues.some((d) => d.index === index),
      );
      return lane ? `${lane.card.name}: ${lane.closes.some((c) => c.index === index) ? 'fecha' : 'vence'}` : '';
    }
    const [first, ...rest] = labels;
    return rest.length ? `${first} +${rest.length}` : (first ?? '');
  }

  private ledgerSummary(index: number, rows: LedgerRow[]): LedgerDay['summary'] {
    const day = this.cashTimeline().days[index - 1];
    switch (this.lens()) {
      case 'caixa':
        return day.balanceWithScheduled === null
          ? { value: null, caption: 'antes do saldo-base' }
          : {
              value: day.balanceWithScheduled,
              neg: day.balanceWithScheduled < 0,
              caption: day.isPlanned
                ? 'previsto'
                : day.isToday && day.balance !== day.balanceWithScheduled
                  ? 'com agendados'
                  : 'no fim do dia',
            };
      case 'gastos': {
        const cumulative = this.spend().days[index - 1].cumulative;
        return { value: -cumulative, caption: `no ${this.periodWord()} até aqui` };
      }
      case 'compromissos': {
        const diff = daysBetween(this.today, day.date);
        const allPaid = rows.every((row) => row.status?.tone === 'done');
        return {
          value: null,
          text: allPaid ? 'pago' : this.countdown(diff),
          caption: allPaid ? '' : ddmm(day.date),
          neg: diff < 0 && !allPaid,
        };
      }
      case 'cartoes': {
        const total = rows.reduce((sum, row) => sum + row.amount, 0);
        return { value: total, caption: `${rows.length} ${rows.length === 1 ? 'compra' : 'compras'}` };
      }
    }
  }

  // ─── Formatting helpers ─────────────────────────────────────────────────

  readonly catLabelFn = (category: string) => this.catLabel(category);
  readonly catToneFn = (category: string) => this.catTone(category);

  readonly fmtBRL = fmtBRL;
  readonly fmtBRLshort = fmtBRLshort;
  readonly categoryDotKind = categoryDotKind;
  readonly ddmm = ddmm;

  catLabel(category: CategoryKey | null): string {
    if (!category) return '';
    if (category === 'cartao') return 'Cartão';
    return this.store.categoryMap()[category]?.label || category.trim() || 'Sem categoria';
  }

  catTone(category: CategoryKey | null): string {
    if (!category?.trim()) return 'misc';
    if (category === 'cartao') return 'card';
    const known = this.store.categoryMap()[category];
    if (known) return known.tone;
    // Unregistered category: a stable colour, so stacked bars stay tellable apart.
    let hash = 0;
    for (const char of category) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    return FALLBACK_TONES[hash % FALLBACK_TONES.length];
  }

  statusOf(event: CashEvent): LedgerRow['status'] {
    if (event.status === 'done') return { label: 'Realizado', tone: 'done' };
    if (event.date < this.today) return { label: 'Em atraso', tone: 'late' };
    if (isInvoiceDue(event)) return { label: 'Vencimento', tone: 'pending' };
    return { label: event.status === 'projected' ? 'Previsto' : 'Agendado', tone: 'pending' };
  }

  countdown(days: number): string {
    if (days === 0) return 'hoje';
    if (days === 1) return 'amanhã';
    if (days === -1) return 'ontem';
    return days > 0 ? `em ${days} dias` : `há ${-days} dias`;
  }

  /** Items listed per "próximos pagamentos" date before collapsing into "+ N outros". */
  readonly UPCOMING_ITEMS = 4;

  /** The items a "próximos pagamentos" date leaves out, one per line. */
  upcomingTip(group: UpcomingGroup, skip = 0): string {
    return group.items
      .slice(skip)
      .map((item) => `${item.label} · ${fmtBRL(-item.amount)}`)
      .join('\n');
  }

  pct(share: number): string {
    // Floor: 99.8% must not read as "100%" while there is still money free.
    return `${Math.floor(share * 100)}%`;
  }

  dayLabel(date: string): string {
    return LONG_DATE.format(new Date(date + 'T12:00:00'));
  }

  weekday(date: string): string {
    return WEEKDAY.format(new Date(date + 'T12:00:00')).replace('.', '');
  }

  saldoBg(balance: number | null, realized: boolean): string {
    if (!realized || balance === null) return '';
    const color = balance >= 0 ? 'var(--positive)' : 'var(--negative)';
    return `color-mix(in oklab, ${color} 11%, var(--surface-2))`;
  }
}

const FALLBACK_TONES = ['food', 'transport', 'home', 'health', 'leisure', 'debt'];

const VIA_LABEL: Record<Commitment['via'], string> = {
  conta: 'Conta',
  cartao: 'No cartão',
  acerto: 'No acerto',
  folha: 'Desconto em folha',
};

const COMMITMENT_STATUS: Record<Commitment['status'], LedgerRow['status']> = {
  paid: { label: 'Pago', tone: 'done' },
  pending: { label: 'A pagar', tone: 'pending' },
  late: { label: 'Em atraso', tone: 'late' },
  projected: { label: 'Previsto', tone: 'pending' },
  info: { label: 'Informativo', tone: 'info' },
};
