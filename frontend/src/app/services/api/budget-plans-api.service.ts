import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { BudgetState } from '../../data/orcamento.data';

export interface BudgetPlan extends BudgetState {
  monthKey: string;
}

@Injectable({ providedIn: 'root' })
export class BudgetPlansApiService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/budget-plans`;

  list(): Observable<BudgetPlan[]> {
    return this.http.get<BudgetPlan[]>(this.base);
  }

  get(monthKey: string): Observable<BudgetPlan> {
    return this.http.get<BudgetPlan>(`${this.base}/${monthKey}`);
  }

  save(monthKey: string, state: BudgetState): Observable<BudgetPlan> {
    return this.http.put<BudgetPlan>(`${this.base}/${monthKey}`, state);
  }
}
