import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { CategoryKey, Debt, DebtInstallment } from '../../data/finance.data';

export interface DebtPayload {
  label: string;
  creditor: string;
  originalAmount: number;
  totalAmount: number;
  totalInstallments: number;
  paidInstallments: number;
  monthlyAmount: number;
  nextDueDate: string;
  category: CategoryKey;
  priority: boolean;
  payrollDeducted: boolean;
  settlement: boolean;
  cardId: string | null;
}

export interface DebtAdvancePayload {
  installmentIds: string[];
  paidAmount: number;
  date: string;
}

@Injectable({ providedIn: 'root' })
export class DebtsApiService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/debts`;

  list(): Observable<Debt[]> {
    return this.http.get<Debt[]>(this.base);
  }

  create(payload: DebtPayload): Observable<Debt> {
    return this.http.post<Debt>(this.base, payload);
  }

  update(id: string, payload: DebtPayload): Observable<Debt> {
    return this.http.put<Debt>(`${this.base}/${id}`, payload);
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(`${this.base}/${id}`);
  }

  installments(id: string): Observable<DebtInstallment[]> {
    return this.http.get<DebtInstallment[]>(`${this.base}/${id}/installments`);
  }

  payNext(id: string): Observable<Debt> {
    return this.http.post<Debt>(`${this.base}/${id}/pay-next`, {});
  }

  payInstallment(id: string): Observable<Debt> {
    return this.payNext(id);
  }

  advance(id: string, payload: DebtAdvancePayload): Observable<Debt> {
    return this.http.post<Debt>(`${this.base}/${id}/advance`, payload);
  }
}
