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
 *    e que ainda não aconteceu.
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
  incomes: number;
  incomeCount: number;
  payments: number;
  paymentCount: number;
  /** null = sem orçamento cadastrado. */
  spending: number | null;
  spendingMonths: SpendingForecastMonth[];
  leftover: number | null;
  /** Sobra sem o gasto previsto — o que a tela mostra quando não há orçamento. */
  leftoverWithoutSpending: number | null;
}

export interface Projection {
  today: string;
  /** Saldo em conta ao fim de hoje (null = saldo-base depois de hoje). */
  balance: number | null;
  freeUntilIncome: FreeUntilIncome;
  horizon: HorizonProjection;
}

@Injectable({ providedIn: 'root' })
export class ProjectionApiService {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiBaseUrl}/projection`;

  get(days: number): Observable<Projection> {
    return this.http.get<Projection>(this.url, { params: { days } });
  }
}
