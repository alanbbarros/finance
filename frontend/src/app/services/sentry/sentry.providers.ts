import {
  EnvironmentProviders,
  ErrorHandler,
  Injectable,
  NgZone,
  inject,
  makeEnvironmentProviders,
  provideAppInitializer,
} from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { reportError, startSentry } from './sentry';

/** O ErrorHandler padrão (log no console) mais o envio ao Sentry, se ligado. */
@Injectable()
export class SentryErrorHandler extends ErrorHandler {
  override handleError(error: unknown): void {
    super.handleError(error);
    reportError(error);
  }
}

/**
 * Sentry do navegador (ADR 0023). Liga junto com a pergunta "quem está
 * logado?" (as duas em paralelo), antes da primeira tela: erro ao abrir o app
 * também é reportado. Sem DSN no backend, não baixa nada. Fora da zona do
 * Angular, como seria num init antes do bootstrap: timers e envios do SDK não
 * disparam detecção de mudanças.
 */
export function provideSentry(): EnvironmentProviders {
  return makeEnvironmentProviders([
    { provide: ErrorHandler, useClass: SentryErrorHandler },
    provideAppInitializer(() => {
      const auth = inject(AuthService);
      return inject(NgZone).runOutsideAngular(() =>
        startSentry({ personalData: () => [auth.user()?.name, auth.user()?.email] }),
      );
    }),
  ]);
}
