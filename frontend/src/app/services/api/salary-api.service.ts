import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../environments/environment';
import { SalaryProfile } from '../../data/salary';

@Injectable({ providedIn: 'root' })
export class SalaryApiService {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiBaseUrl}/salary-profile`;

  /** null quando ainda não há perfil (204). */
  get() {
    return this.http.get<SalaryProfile | null>(this.url);
  }

  save(profile: SalaryProfile) {
    return this.http.put<SalaryProfile>(this.url, profile);
  }
}
