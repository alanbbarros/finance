import { ApplicationConfig, inject, provideAppInitializer, provideZoneChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';

import { routes } from './app.routes';
import { AuthService } from './services/auth/auth.service';
import { authInterceptor } from './services/auth/auth.interceptor';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes),
    // O HttpClient já devolve o cookie XSRF-TOKEN no cabeçalho X-XSRF-TOKEN
    // em todo POST/PUT/DELETE para a mesma origem (CSRF do Spring, modo SPA).
    provideHttpClient(withFetch(), withInterceptors([authInterceptor])),
    // Pergunta ao backend quem está logado antes de mostrar qualquer tela.
    provideAppInitializer(() => inject(AuthService).load()),
  ],
};
