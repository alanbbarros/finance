import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from './auth.service';

/** 401 da API no meio do uso = sessão expirada: volta para a tela de login. */
export const authInterceptor: HttpInterceptorFn = (request, next) => {
  const auth = inject(AuthService);
  return next(request).pipe(
    catchError((error: unknown) => {
      if (
        error instanceof HttpErrorResponse &&
        error.status === 401 &&
        request.url.startsWith(environment.apiBaseUrl) &&
        auth.status() === 'in'
      ) {
        auth.sessionExpired();
      }
      return throwError(() => error);
    }),
  );
};
