import type { Breadcrumb, ErrorEvent } from '@sentry/browser';

/**
 * Último filtro antes de um erro do navegador sair para o Sentry (ADR 0023):
 * nada de valores financeiros nem dados pessoais. Espelha o SentryScrubber do
 * backend: valores com centavos (e qualquer "R$ ..."), e-mails e CPFs viram
 * marcadores; usuário, corpo, cookies e query string nunca saem.
 */

/** Nome e e-mail de quem está logado (o Angular sabe pelo /api/me). */
export type PersonalData = readonly (string | null | undefined)[];

const MASKS: readonly (readonly [RegExp, string])[] = [
  // Query string e fragmento de URL: filtros da tela podem levar valores.
  [/((?:https?:\/\/|\/)[^\s?#"'<>]*)[?#][^\s"'<>]*/g, '$1'],
  [/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, '[cpf]'],
  [/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]'],
  // Detalhe de constraint do Postgres repassado pela API: "Key (description)=(Mercado X)".
  [/\)=\([^)]*\)/g, ')=([dado])'],
  // Com o símbolo, qualquer número é valor: "R$ 50", "R$ 1.234,56".
  [/R\$\s*-?\d+(?:[.,]\d+)*/g, '[valor]'],
  // Número depois de um nome de valor, mesmo inteiro: {"amount":-45},
  // "Saldo 100", "Previous value: '1234.5'".
  [
    /((?:amount|value|valor|saldo|balance|total|limit|limite|price|gross|bruto)["']?\s*[:=]?\s*["']?)-?\d+(?:[.,]\d+)*/gi,
    '$1[valor]',
  ],
  // 1.234,56 · 1234,56 · 1234.56 · -10.00 · 45.9 (um número do JavaScript
  // perde o zero final), sem pegar pedaço de data (15.12.2026), de IP
  // (192.168.10.20) nem de versão (21.2.27).
  [/(?<![\d.,])-?(?:\d{1,3}(?:[.\s]\d{3})*,\d{2}|\d+[.,]\d{1,2})(?![.,]?\d)/g, '[valor]'],
];

/** Dados de breadcrumb que saem; o resto (tamanho de corpo, query, componente) fica. */
const BREADCRUMB_DATA = ['method', 'status_code', 'url', 'from', 'to'] as const;
const URL_KEYS: readonly string[] = ['url', 'from', 'to'];

/**
 * Valores pessoais conhecidos, o primeiro nome, as outras partes do nome com
 * 4+ letras e o usuário do e-mail: "Ana Maria dos Santos" mascara também
 * "Ana", "Maria" e "Santos", mas não "dos".
 */
function personalTerms(personal: PersonalData): string[] {
  const terms = new Set<string>();
  for (const value of personal) {
    const text = value?.trim();
    if (!text || text.length < 3) continue;
    terms.add(text);
    const [first, ...rest] = text.split(/\s+/);
    if (first.length >= 3) terms.add(first);
    for (const part of rest) {
      if (part.length >= 4) terms.add(part);
    }
    const at = text.indexOf('@');
    if (at >= 3) terms.add(text.slice(0, at));
  }
  // Mais longos primeiro: o nome inteiro some antes das partes.
  return [...terms].sort((a, b) => b.length - a.length);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function mask(text: string, personal: PersonalData = []): string {
  let masked = text;
  for (const term of personalTerms(personal)) {
    masked = masked.replace(
      new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(term)}(?![\\p{L}\\p{N}])`, 'giu'),
      '[usuário]',
    );
  }
  for (const [pattern, replacement] of MASKS) {
    masked = masked.replace(pattern, replacement);
  }
  return masked;
}

function maskUrl(url: string, personal: PersonalData): string {
  return mask(url.replace(/[?#][\s\S]*$/, ''), personal);
}

/** Breadcrumb de console nunca sai: um console.log pode levar qualquer dado. */
export function scrubBreadcrumb(breadcrumb: Breadcrumb, personal: PersonalData = []): Breadcrumb | null {
  if (breadcrumb.category === 'console') return null;
  const scrubbed: Breadcrumb = { ...breadcrumb };
  if (scrubbed.message) scrubbed.message = mask(scrubbed.message, personal);
  delete scrubbed.data;
  const data: Record<string, unknown> = {};
  for (const key of BREADCRUMB_DATA) {
    const value: unknown = breadcrumb.data?.[key];
    if (typeof value === 'string')
      data[key] = URL_KEYS.includes(key) ? maskUrl(value, personal) : mask(value, personal);
    else if (typeof value === 'number') data[key] = value;
  }
  if (Object.keys(data).length > 0) scrubbed.data = data;
  return scrubbed;
}

export function scrubEvent(event: ErrorEvent, personal: PersonalData = []): ErrorEvent {
  delete event.user;
  // "extra" guarda o objeto inteiro quando o erro não é um Error (ex.: a
  // resposta HTTP com o corpo); nada nosso usa esse campo.
  delete event.extra;
  if (event.request) {
    const { url, headers } = event.request;
    const userAgent = Object.entries(headers ?? {}).find(([name]) => name.toLowerCase() === 'user-agent')?.[1];
    event.request = {
      ...(url ? { url: maskUrl(url, personal) } : {}),
      ...(userAgent ? { headers: { 'User-Agent': userAgent } } : {}),
    };
  }
  if (event.message) event.message = mask(event.message, personal);
  if (event.logentry) {
    event.logentry = event.logentry.message ? { message: mask(event.logentry.message, personal) } : {};
  }
  if (event.transaction) event.transaction = maskUrl(event.transaction, personal);
  for (const exception of event.exception?.values ?? []) {
    if (exception.value) exception.value = mask(exception.value, personal);
  }
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs
      .map((breadcrumb) => scrubBreadcrumb(breadcrumb, personal))
      .filter((breadcrumb): breadcrumb is Breadcrumb => breadcrumb !== null);
  }
  return event;
}
