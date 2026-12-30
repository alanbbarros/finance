import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { CardInstallment, CreditCard } from '../../data/finance.data';
import { ApiTransaction } from './transactions-api.service';

export interface AddPurchasePayload {
  label: string;
  total: number;
  installments: number;
  /** Data da compra (YYYY-MM-DD): decide a fatura da primeira parcela. Sem ela, vale hoje. */
  date?: string | null;
}

export type CardBrand = 'VISA' | 'MASTER' | 'ELO' | 'AMEX' | 'HIPER' | 'OUTRO';

export interface CardPayload {
  name: string;
  color: string;
  last4: string;
  brand?: CardBrand | null;
  creditLimit?: number | null;
  invoiceDue: number;
  closeDay: number;
}

export interface CardInvoice {
  startDate: string;
  closeDate: string;
  dueDate: string;
  total: number;
  transactions: ApiTransaction[];
  installments: CardInstallment[];
}

@Injectable({ providedIn: 'root' })
export class CardsApiService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/cards`;

  list(): Observable<CreditCard[]> {
    return this.http.get<CreditCard[]>(this.base);
  }

  create(payload: CardPayload): Observable<CreditCard> {
    return this.http.post<CreditCard>(this.base, payload);
  }

  update(id: string, payload: CardPayload): Observable<CreditCard> {
    return this.http.put<CreditCard>(`${this.base}/${id}`, payload);
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(`${this.base}/${id}`);
  }

  markPaid(id: string, closeDate: string): Observable<CreditCard> {
    return this.http.post<CreditCard>(`${this.base}/${id}/mark-paid`, {}, { params: { closeDate } });
  }

  addPurchase(id: string, payload: AddPurchasePayload): Observable<CreditCard> {
    return this.http.post<CreditCard>(`${this.base}/${id}/purchases`, payload);
  }

  invoice(id: string, ref?: string): Observable<CardInvoice> {
    const suffix = ref ? `?ref=${ref}` : '';
    return this.http.get<CardInvoice>(`${this.base}/${id}/invoice${suffix}`);
  }
}
