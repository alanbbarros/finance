import { ApplicationConfig, inject, provideAppInitializer, provideZoneChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideHttpClient, withFetch, withInterceptors, withXsrfConfiguration } from '@angular/common/http';

import { routes } from './app.routes';
import { AuthService } from './services/auth/auth.service';
import { authInterceptor } from './services/auth/auth.interceptor';
import { provideSentry } from './services/sentry/sentry.providers';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes),
    // CSRF do Spring no modo SPA: o HttpClient devolve o cookie XSRF-TOKEN no
    // cabeçalho X-XSRF-TOKEN em todo POST/PUT/DELETE para a mesma origem (por
    // isso o apiBaseUrl é relativo). São os nomes padrão dos dois lados; ficam
    // explícitos porque o backend depende deles.
    provideHttpClient(
      withFetch(),
      withInterceptors([authInterceptor]),
      withXsrfConfiguration({ cookieName: 'XSRF-TOKEN', headerName: 'X-XSRF-TOKEN' }),
    ),
    // Pergunta ao backend quem está logado antes de mostrar qualquer tela.
    provideAppInitializer(() => inject(AuthService).load()),
    provideSentry(),
  ],
};
