import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

/**
 * "Quanto do meu dinheiro está livre?" — calculado no backend (GET /projection),
 * para a Visão e o bot darem a mesma resposta:
 *
 * 1. Livre até o próximo salário: o saldo de hoje menos tudo que vence até o
 *    dia em que entra o próximo dinheiro. Salário que ainda não caiu não conta.
 * 2. Sobra projetada na janela (30/60/90 dias): saldo + entradas a receber
 *    − contas e faturas conhecidas − o gasto do dia a dia que o orçamento prevê
 *    e que ainda não aconteceu. Entrada atrasada e não marcada como recebida
 *    conta como a receber (não no Livre).
 * 3. Pendências: atrasados ainda não marcados como feitos, para a Visão
 *    perguntar "Recebeu?"/"Pagou?".
 */
export interface FreeUntilIncome {
  /** Data do próximo dinheiro entrando (null = nada previsto). */
  incomeDate: string | null;
  incomeLabel: string | null;
  incomeAmount: number;
  /** Pagamentos que vencem até a data do próximo dinheiro (inclusive). */
  dueBefore: number;
  dueCount: number;
  free: number | null;
}

export interface SpendingForecastMonth {
  month: string;
  ceiling: number;
  /** Já gasto no mês (só para o mês corrente). */
  spent: number;
  /** Fração do mês coberta pela janela, a partir de hoje. */
  share: number;
  forecast: number;
  /** O teto veio do orçamento de outro mês (cópia do mais recente). */
  borrowed: boolean;
}

export interface HorizonProjection {
  start: string;
  end: string;
  balance: number | null;
  /** A receber: entradas da janela + atrasadas ainda não marcadas como recebidas. */
  incomes: number;
  incomeCount: number;
  /** A parte de `incomes` que está atrasada (já devia ter caído e não foi marcada). */
  overdueIncomes: number;
  overdueIncomeCount: number;
  payments: number;
  paymentCount: number;
  /** null = sem orçamento cadastrado. */
  spending: number | null;
  spendingMonths: SpendingForecastMonth[];
  leftover: number | null;
  /** Sobra sem o gasto previsto — o que a tela mostra quando não há orçamento. */
  leftoverWithoutSpending: number | null;
}

/**
 * Lançamento atrasado que ainda não foi marcado como feito. A tela pergunta
 * "Recebeu?" (entrada) ou "Pagou?" (conta) e marca com POST /transactions/{id}/mark-done.
 */
export interface PendingConfirmation {
  id: string;
  kind: 'income' | 'payment';
  date: string;
  label: string;
  /** Valor do lançamento, com sinal (entrada > 0, conta < 0). */
  amount: number;
}

export interface Projection {
  today: string;
  /** Saldo em conta ao fim de hoje (null = saldo-base depois de hoje). */
  balance: number | null;
  freeUntilIncome: FreeUntilIncome;
  horizon: HorizonProjection;
  /** Atrasados não marcados, do mais antigo ao mais novo. */
  pendingConfirmations: PendingConfirmation[];
}

@Injectable({ providedIn: 'root' })
export class ProjectionApiService {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiBaseUrl}/projection`;

  get(days: number): Observable<Projection> {
    return this.http.get<Projection>(this.url, { params: { days } });
  }
}
