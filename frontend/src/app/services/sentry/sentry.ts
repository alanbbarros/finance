import type { BrowserOptions, ExhaustiveDataCollection } from '@sentry/browser';
import { environment } from '../../../environments/environment';
import { type PersonalData, scrubBreadcrumb, scrubEvent } from './sentry-privacy';

/**
 * Sentry do navegador (ADR 0023). A mesma imagem roda em dev, sandbox e
 * produção, então o DSN não entra no build: o backend entrega em
 * /api/client-config (público, para erro na tela de login também chegar).
 * Sem DSN, o SDK nem é baixado (fica num chunk separado).
 */

/** O que /api/client-config traz em `sentry` quando o DSN está configurado. */
export interface SentryClientConfig {
  dsn: string;
  environment: string;
  release: string;
}

export type SentrySdk = typeof import('./sentry-sdk');

export interface StartSentryOptions {
  /** Nome e e-mail de quem está logado: viram "[usuário]" em tudo que sai. */
  personalData?: () => PersonalData;
  loadConfig?: () => Promise<SentryClientConfig | null>;
  loadSdk?: () => Promise<SentrySdk>;
}

let sdk: SentrySdk | null = null;

async function fetchClientConfig(): Promise<SentryClientConfig | null> {
  const response = await fetch(`${environment.apiBaseUrl}/client-config`);
  if (!response.ok) return null;
  const body = (await response.json()) as { sentry?: SentryClientConfig | null };
  return body.sentry ?? null;
}

export function sentryOptions(config: SentryClientConfig, personalData: () => PersonalData): BrowserOptions {
  return {
    dsn: config.dsn,
    environment: config.environment,
    release: config.release,
    // O SDK não coleta dado pessoal (no SDK 11 é o que era o sendDefaultPii:
    // false): sem IP, cookies, corpos nem query strings; dos cabeçalhos, só o
    // User-Agent (navegador e sistema no painel). Exhaustive: categoria nova
    // numa atualização do SDK quebra o build até alguém decidir sobre ela.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: { request: { allow: ['User-Agent'] }, response: false },
      httpBodies: [],
      urlQueryParams: false,
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
      mcp: { inputs: false, outputs: false },
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
      frameContextLines: 0,
    } satisfies ExhaustiveDataCollection,
    // Só erros. Sem tracesSampleRate nem browserTracingIntegration, não há
    // tracing; Session Replay nem é importado. Breadcrumb de console fora.
    integrations: (defaults) => defaults.filter((integration) => integration.name !== 'Console'),
    beforeSend: (event) => scrubEvent(event, personalData()),
    beforeBreadcrumb: (breadcrumb) => scrubBreadcrumb(breadcrumb, personalData()),
  };
}

/**
 * Liga o Sentry se o backend mandar um DSN. Nunca falha: Sentry fora do ar ou
 * bloqueado não pode impedir o app de abrir. Devolve se ligou.
 */
export async function startSentry({
  personalData = () => [],
  loadConfig = fetchClientConfig,
  loadSdk = () => import('./sentry-sdk'),
}: StartSentryOptions = {}): Promise<boolean> {
  try {
    const config = await loadConfig();
    if (!config?.dsn) return false;
    const sentry = await loadSdk();
    sentry.init(sentryOptions(config, personalData));
    sdk = sentry;
    return true;
  } catch (error) {
    console.warn('Sentry desligado: não foi possível iniciar', error);
    return false;
  }
}

/**
 * O Angular embrulha alguns erros em `ngOriginalError`. HttpErrorResponse não
 * é Error: o Sentry guardaria o objeto inteiro (com o corpo da resposta); vai
 * só a mensagem, que o filtro ainda limpa.
 */
export function unwrapError(error: unknown): unknown {
  const original = isRecord(error) ? error['ngOriginalError'] : undefined;
  const current = original ?? error;
  if (isRecord(current) && !(current instanceof Error) && current['name'] === 'HttpErrorResponse') {
    const http = new Error(String(current['message']));
    http.name = 'HttpErrorResponse';
    return http;
  }
  return current;
}

/** Erro que chegou ao ErrorHandler do Angular. Sem Sentry ligado, não faz nada. */
export function reportError(error: unknown): void {
  sdk?.captureException(unwrapError(error), { mechanism: { type: 'angular.error_handler', handled: false } });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
