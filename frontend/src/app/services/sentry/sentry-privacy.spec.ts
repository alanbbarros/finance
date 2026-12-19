import type { ErrorEvent } from '@sentry/browser';
import { describe, expect, it } from 'vitest';
import { mask, scrubBreadcrumb, scrubEvent } from './sentry-privacy';

// Nada de valor financeiro nem dado pessoal sai do navegador para o Sentry
// (ADR 0023). Mesmos casos do SentryScrubberTest do backend, mais os do
// navegador: R$, query string, nome de quem está logado e breadcrumbs.

const event = (fields: Partial<ErrorEvent>): ErrorEvent => ({ type: undefined, ...fields });

describe('mask', () => {
  it('troca valores, e-mails e CPF por marcadores', () => {
    expect(mask('Saldo 1.234,56 menor que 2000.00 para ana@exemplo.com, CPF 123.456.789-09')).toBe(
      'Saldo [valor] menor que [valor] para [email], CPF [cpf]',
    );
    expect(mask('Falha ao lançar -45,90 na fatura')).toBe('Falha ao lançar [valor] na fatura');
  });

  it('com R$, qualquer número é valor, inclusive sem centavos e com espaço do pipe de moeda', () => {
    expect(mask('Pagar R$ 50 hoje')).toBe('Pagar [valor] hoje');
    expect(mask('Total R$ 1.234,56.')).toBe('Total [valor].');
    expect(mask('Limite de R$1.500 estourado')).toBe('Limite de [valor] estourado');
  });

  it('pega valor vindo de número do JavaScript (sem zero final) e inteiro depois de nome de valor', () => {
    expect(mask('Lançou 45.9 no cartão')).toBe('Lançou [valor] no cartão');
    expect(mask('Saldo 100 abaixo do limite: 250')).toBe('Saldo [valor] abaixo do limite: [valor]');
    expect(mask('{"amount":-45,"description":"x"}')).toBe('{"amount":[valor],"description":"x"}');
    expect(mask("Previous value: '1234.5'. Current value: '1234.6'.")).toBe(
      "Previous value: '[valor]'. Current value: '[valor]'.",
    );
  });

  it('mantém ids, datas, IPs e versões legíveis', () => {
    expect(mask('Recorrência 42 em 2026-12-15 não encontrada')).toBe('Recorrência 42 em 2026-12-15 não encontrada');
    expect(mask('vencimento 15.12.2026 via 192.168.10.20')).toBe('vencimento 15.12.2026 via 192.168.10.20');
    expect(mask('Angular 21.2.27, status 500, linha 15')).toBe('Angular 21.2.27, status 500, linha 15');
  });

  it('esconde o detalhe de constraint do Postgres', () => {
    expect(mask('Detail: Key (description, amount)=(Mercado X, 10.50) already exists.')).toBe(
      'Detail: Key (description, amount)=([dado]) already exists.',
    );
  });

  it('tira query string e fragmento das URLs no texto', () => {
    expect(mask('Http failure response for https://app.example/api/cards?month=2026-12&q=mercado: 500')).toBe(
      'Http failure response for https://app.example/api/cards 500',
    );
    expect(mask('GET /api/transactions?amount=10 falhou')).toBe('GET /api/transactions falhou');
    expect(mask('Por quê? Sem URL aqui.')).toBe('Por quê? Sem URL aqui.');
  });

  it('esconde nome e e-mail de quem está logado, inteiros ou em partes', () => {
    const personal = ['Ana Maria dos Santos', 'ana.santos@exemplo.com'];

    expect(mask('Olá, Ana Maria dos Santos (ana.santos@exemplo.com)', personal)).toBe('Olá, [usuário] ([usuário])');
    expect(mask('button[aria-label="Perfil de maria"]', personal)).toBe('button[aria-label="Perfil de [usuário]"]');
    // O primeiro nome conta mesmo curto; "dos" e pedaços de outras palavras ficam.
    expect(mask('Ana viu os lançamentos dos cartões em Santosville', personal)).toBe(
      '[usuário] viu os lançamentos dos cartões em Santosville',
    );
    expect(mask('Conta ana.santos sem acesso', personal)).toBe('Conta [usuário] sem acesso');
  });
});

describe('scrubBreadcrumb', () => {
  it('descarta breadcrumb de console', () => {
    expect(scrubBreadcrumb({ category: 'console', message: 'saldo 10,50', data: { arguments: [10.5] } })).toBeNull();
  });

  it('de uma chamada HTTP, mantém só método, status e caminho sem query', () => {
    const crumb = scrubBreadcrumb({
      category: 'fetch',
      type: 'http',
      data: {
        method: 'GET',
        url: '/api/transactions?month=2026-12',
        status_code: 500,
        request_body_size: 120,
        'url.query': 'month=2026-12',
      },
    });

    expect(crumb).toEqual({
      category: 'fetch',
      type: 'http',
      data: { method: 'GET', url: '/api/transactions', status_code: 500 },
    });
  });

  it('mascara o seletor do clique e a navegação', () => {
    expect(scrubBreadcrumb({ category: 'ui.click', message: 'button[title="Pagar R$ 1.234,56"]' })?.message).toBe(
      'button[title="Pagar [valor]"]',
    );
    expect(
      scrubBreadcrumb({ category: 'navigation', data: { from: '/lancamentos?busca=mercado', to: '/cartoes#fatura' } })
        ?.data,
    ).toEqual({ from: '/lancamentos', to: '/cartoes' });
  });
});

describe('scrubEvent', () => {
  it('tira usuário, extras, corpo, cookies e query string; dos cabeçalhos fica o User-Agent', () => {
    const sent = scrubEvent(
      event({
        user: { email: 'ana@exemplo.com', ip_address: '{{auto}}' },
        extra: { __serialized__: { error: { amount: 99.9 } } },
        request: {
          url: 'https://app.example/lancamentos?busca=mercado#topo',
          data: '{"amount":99.90}',
          cookies: { SESSION: 'abc' },
          query_string: 'busca=mercado',
          headers: { 'User-Agent': 'Firefox', Referer: 'https://app.example/?q=1', Cookie: 'SESSION=abc' },
        },
      }),
    );

    expect(sent.user).toBeUndefined();
    expect(sent.extra).toBeUndefined();
    expect(sent.request).toEqual({ url: 'https://app.example/lancamentos', headers: { 'User-Agent': 'Firefox' } });
  });

  it('mascara mensagens, exceções e breadcrumbs, com o nome de quem está logado', () => {
    const sent = scrubEvent(
      event({
        message: 'Falha ao lançar R$ 45,90',
        logentry: { message: 'Saldo 1.234,56', params: [1234.56] },
        exception: { values: [{ type: 'Error', value: 'Ana Santos estourou 2000.00 no cartão' }] },
        breadcrumbs: [
          { category: 'console', message: 'debug 10,50' },
          { category: 'ui.click', message: 'span[title="Ana Santos"]' },
        ],
      }),
      ['Ana Santos', 'ana@exemplo.com'],
    );

    expect(sent.message).toBe('Falha ao lançar [valor]');
    expect(sent.logentry).toEqual({ message: 'Saldo [valor]' });
    expect(sent.exception?.values?.[0].value).toBe('[usuário] estourou [valor] no cartão');
    expect(sent.breadcrumbs).toEqual([{ category: 'ui.click', message: 'span[title="[usuário]"]' }]);
  });
});
