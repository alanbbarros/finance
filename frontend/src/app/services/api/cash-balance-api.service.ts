import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../environments/environment';
import { CashBalanceReference } from '../../data/cash-timeline';

@Injectable({ providedIn: 'root' })
export class CashBalanceApiService {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiBaseUrl}/cash-balance`;

  get() {
    return this.http.get<CashBalanceReference | null>(this.url);
  }
}
