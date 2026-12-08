import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { CategoryKey } from '../../data/finance.data';

export interface ApiRecurringTransaction {
  id: string;
  label: string;
  amount: number;
  category: string;
  dayOfMonth: number;
  cardId: string | null;
  cardName: string | null;
  startDate: string;
  endDate: string | null;
  currentInstallment: number | null;
  totalInstallments: number | null;
  active: boolean;
}

export interface RecurringPayload {
  label: string;
  amount: number;
  category: CategoryKey;
  dayOfMonth: number;
  cardId: string | null;
  startDate: string;
  endDate: string | null;
  currentInstallment: number | null;
  totalInstallments: number | null;
  active: boolean;
}

@Injectable({ providedIn: 'root' })
export class RecurringApiService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/recurring-transactions`;

  list(): Observable<ApiRecurringTransaction[]> {
    return this.http.get<ApiRecurringTransaction[]>(this.base);
  }

  create(payload: RecurringPayload): Observable<ApiRecurringTransaction> {
    return this.http.post<ApiRecurringTransaction>(this.base, payload);
  }

  update(id: string, payload: RecurringPayload): Observable<ApiRecurringTransaction> {
    return this.http.put<ApiRecurringTransaction>(`${this.base}/${id}`, payload);
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(`${this.base}/${id}`);
  }
}
