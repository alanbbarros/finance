import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { CategoryKey, TransactionStatus } from '../../data/finance.data';

export interface ApiTransaction {
  id: string;
  date: string;
  amount: number;
  invoiceInstallments?: number | null;
  category: string;
  label: string;
  status: string;
  type: string;
  debtPayment?: boolean;
  thirdParty: boolean;
  settled: boolean;
  editable: boolean;
  cardId: string | null;
  cardName: string | null;
  cardColor: string | null;
  recurringId: string | null;
}

export interface TransactionPayload {
  date: string;
  amount: number;
  category: CategoryKey;
  label: string;
  status: TransactionStatus;
  cardId: string | null;
  thirdParty?: boolean;
}

@Injectable({ providedIn: 'root' })
export class TransactionsApiService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/transactions`;

  list(): Observable<ApiTransaction[]> {
    return this.http.get<ApiTransaction[]>(this.base);
  }

  create(payload: TransactionPayload): Observable<ApiTransaction> {
    return this.http.post<ApiTransaction>(this.base, payload);
  }

  update(id: string, payload: TransactionPayload): Observable<ApiTransaction> {
    return this.http.put<ApiTransaction>(`${this.base}/${id}`, payload);
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(`${this.base}/${id}`);
  }

  /** `amount` (com sinal) é o valor real, quando foi diferente do previsto. */
  markDone(id: string, amount?: number): Observable<ApiTransaction> {
    return this.http.post<ApiTransaction>(`${this.base}/${id}/mark-done`, { amount });
  }
}
