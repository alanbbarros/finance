import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export type SettlementItemKind = 'debt_installment' | 'third_party_tx' | 'adjustment';

export interface SettlementItem {
  kind: SettlementItemKind;
  label: string;
  /** Positivo aumenta o repasse; negativo (compras do pai no meu cartao) abate. */
  amount: number;
  date: string;
  debtInstallmentId: string | null;
  transactionId: string | null;
  cardName: string | null;
  cardColor: string | null;
}

export interface SettlementMonth {
  monthKey: string;
  status: 'preview' | 'confirmed';
  settledOn: string | null;
  totalDebits: number;
  totalCredits: number;
  total: number;
  transactionId: string | null;
  items: SettlementItem[];
}

export interface SettlementSummary {
  monthKey: string;
  settledOn: string;
  totalAmount: number;
  itemCount: number;
}

export interface SettlementConfirmPayload {
  date: string;
  adjustment?: number | null;
  adjustmentLabel?: string | null;
}

@Injectable({ providedIn: 'root' })
export class SettlementsApiService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/settlements`;

  list(): Observable<SettlementSummary[]> {
    return this.http.get<SettlementSummary[]>(this.base);
  }

  month(monthKey: string): Observable<SettlementMonth> {
    return this.http.get<SettlementMonth>(`${this.base}/${monthKey}`);
  }

  confirm(monthKey: string, payload: SettlementConfirmPayload): Observable<SettlementMonth> {
    return this.http.post<SettlementMonth>(`${this.base}/${monthKey}/confirm`, payload);
  }

  undo(monthKey: string): Observable<void> {
    return this.http.delete<void>(`${this.base}/${monthKey}`);
  }
}
