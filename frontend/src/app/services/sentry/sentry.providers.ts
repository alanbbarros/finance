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

/** Quanto a primeira tela espera pelo Sentry; depois disso ele termina de ligar em segundo plano. */
const STARTUP_WAIT_MS = 3000;

/**
 * Sentry do navegador (ADR 0023). Liga junto com a pergunta "quem está
 * logado?" (as duas em paralelo), antes da primeira tela, para erro ao
 * desenhá-la também ser reportado; uma falha do próprio bootstrap só vai para
 * o console. Sem DSN no backend, não baixa nada. Fora da zona do Angular, como
 * seria num init antes do bootstrap: timers e envios do SDK não disparam
 * detecção de mudanças.
 */
export function provideSentry(): EnvironmentProviders {
  return makeEnvironmentProviders([
    { provide: ErrorHandler, useClass: SentryErrorHandler },
    provideAppInitializer(() => {
      const auth = inject(AuthService);
      return inject(NgZone).runOutsideAngular(() =>
        Promise.race([
          startSentry({ personalData: () => [auth.user()?.name, auth.user()?.email] }),
          // Rede travada no /api/client-config ou no chunk do SDK não segura o app.
          new Promise<void>((resolve) => setTimeout(resolve, STARTUP_WAIT_MS)),
        ]),
      );
    }),
  ]);
}
