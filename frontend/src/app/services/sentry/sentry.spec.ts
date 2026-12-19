import type { BrowserOptions, ErrorEvent } from '@sentry/browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SentryClientConfig, SentrySdk } from './sentry';

type Integration = ReturnType<typeof import('@sentry/browser').getDefaultIntegrations>[number];

// O Sentry do navegador só liga com DSN vindo do backend (ADR 0023): vazio em
// dev, sandbox, testes e E2E, e aí o SDK nem é baixado.

const CONFIG: SentryClientConfig = {
  dsn: 'https://public@o0.ingest.sentry.io/0',
  environment: 'production',
  release: '0.3.1',
};

// Estado do módulo (o SDK ligado) zerado a cada teste.
async function load() {
  vi.resetModules();
  return import('./sentry');
}

function fakeSdk() {
  const sdk = { init: vi.fn(), captureException: vi.fn() };
  return { sdk, loadSdk: vi.fn(async () => sdk as unknown as SentrySdk) };
}

describe('startSentry', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sem DSN não baixa nem inicia o SDK, e reportError não faz nada', async () => {
    const { startSentry, reportError } = await load();
    const { sdk, loadSdk } = fakeSdk();

    expect(await startSentry({ loadConfig: async () => null, loadSdk })).toBe(false);
    expect(await startSentry({ loadConfig: async () => ({ ...CONFIG, dsn: '' }), loadSdk })).toBe(false);
    reportError(new Error('boom'));

    expect(loadSdk).not.toHaveBeenCalled();
    expect(sdk.captureException).not.toHaveBeenCalled();
  });

  it('falha ao ler a configuração ou baixar o SDK não derruba o app', async () => {
    const { startSentry } = await load();

    expect(await startSentry({ loadConfig: () => Promise.reject(new TypeError('Failed to fetch')) })).toBe(false);
    expect(
      await startSentry({ loadConfig: async () => CONFIG, loadSdk: () => Promise.reject(new Error('chunk')) }),
    ).toBe(false);
  });

  it('com DSN inicia com environment e release do backend, sem PII, tracing nem replay', async () => {
    const { startSentry } = await load();
    const { sdk, loadSdk } = fakeSdk();

    expect(await startSentry({ loadConfig: async () => CONFIG, loadSdk })).toBe(true);

    const options = sdk.init.mock.calls[0][0] as BrowserOptions;
    expect(options).toMatchObject({ dsn: CONFIG.dsn, environment: 'production', release: '0.3.1' });
    expect(options.dataCollection).toMatchObject({
      userInfo: false,
      cookies: false,
      httpBodies: [],
      urlQueryParams: false,
      httpHeaders: { request: { allow: ['User-Agent'] }, response: false },
    });
    expect(options.tracesSampleRate).toBeUndefined();
    expect(options.tracesSampler).toBeUndefined();
    expect(Object.keys(options).filter((key) => /replay/i.test(key))).toEqual([]);

    // Contra as integrações padrão de verdade: se o SDK renomear a de console,
    // o teste falha em vez de o filtro deixar de agir em silêncio.
    const { getDefaultIntegrations } = await import('@sentry/browser');
    const defaults = getDefaultIntegrations({});
    const integrations = options.integrations as (defaults: Integration[]) => Integration[];
    const names = integrations(defaults).map((integration) => integration.name);
    expect(defaults.map((integration) => integration.name)).toContain('Console');
    expect(names).not.toContain('Console');
    expect(names).toEqual(expect.arrayContaining(['Breadcrumbs', 'GlobalHandlers', 'HttpContext']));
  });

  it('beforeSend e beforeBreadcrumb passam pelo filtro, com o nome de quem está logado', async () => {
    const { startSentry } = await load();
    const { sdk, loadSdk } = fakeSdk();
    let user = 'Ana Santos';

    await startSentry({ loadConfig: async () => CONFIG, loadSdk, personalData: () => [user] });
    const options = sdk.init.mock.calls[0][0] as BrowserOptions;
    user = 'Bruno Lima';

    const event = options.beforeSend?.(
      { type: undefined, message: 'Bruno Lima pagou R$ 10,00', user: { email: 'b@exemplo.com' } },
      {},
    ) as ErrorEvent;
    expect(event.message).toBe('[usuário] pagou [valor]');
    expect(event.user).toBeUndefined();
    expect(options.beforeBreadcrumb?.({ category: 'console', message: 'oi' })).toBeNull();
  });
});

describe('reportError', () => {
  it('manda o erro original, e de uma resposta HTTP só a mensagem, sem o corpo', async () => {
    const { startSentry, reportError } = await load();
    const { sdk, loadSdk } = fakeSdk();
    await startSentry({ loadConfig: async () => CONFIG, loadSdk });

    const original = new TypeError('x is undefined');
    reportError({ ngOriginalError: original });
    reportError({
      name: 'HttpErrorResponse',
      message: 'Http failure response for /api/cards: 500 OK',
      status: 500,
      error: { amount: 1234.56, description: 'Mercado' },
    });

    expect(sdk.captureException.mock.calls[0][0]).toBe(original);
    const http = sdk.captureException.mock.calls[1][0] as Error;
    expect(http).toBeInstanceOf(Error);
    expect(http.name).toBe('HttpErrorResponse');
    expect(http.message).toBe('Http failure response for /api/cards: 500 OK');
    expect(Object.keys(http)).not.toContain('error');
    expect(sdk.captureException.mock.calls[1][1]).toEqual({
      mechanism: { type: 'angular.error_handler', handled: false },
    });
  });
});
