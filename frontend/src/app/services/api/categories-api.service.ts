import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface ApiCategory {
  id: string;
  slug: string;
  label: string;
  kind: 'income' | 'expense';
  tone: string;
  archived: boolean;
  sortOrder: number;
}

export interface CategoryPayload {
  slug: string;
  label: string;
  kind: 'income' | 'expense';
  tone: string;
  sortOrder?: number;
}

@Injectable({ providedIn: 'root' })
export class CategoriesApiService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/categories`;

  list(): Observable<ApiCategory[]> {
    return this.http.get<ApiCategory[]>(this.base);
  }

  create(payload: CategoryPayload): Observable<ApiCategory> {
    return this.http.post<ApiCategory>(this.base, payload);
  }

  update(id: string, payload: CategoryPayload): Observable<ApiCategory> {
    return this.http.put<ApiCategory>(`${this.base}/${id}`, payload);
  }

  archive(id: string): Observable<ApiCategory> {
    return this.http.delete<ApiCategory>(`${this.base}/${id}`);
  }
}
