/**
 * Sessão autenticada para scripts que falam com a API (seed, sandbox).
 *
 * A API exige login (ADR 0008): cookie de sessão + cabeçalho X-XSRF-TOKEN nas
 * escritas. Dois jeitos de obter a sessão:
 *   - API_SESSION=<valor do cookie SESSION>: copie do navegador já logado
 *     (DevTools > Application > Cookies). Serve para o dev com o Google real.
 *   - sem API_SESSION: faz o login sozinho, seguindo os redirects. Só funciona
 *     com o OIDC de mentira do sandbox; com o Google real ele para e explica.
 */

const SESSION = 'SESSION';
const XSRF = 'XSRF-TOKEN';
// Tela de login do Google (authorization endpoint do OIDC). Compara a origem
// inteira: "termina com google.com" aceitaria evilgoogle.com.
const GOOGLE_LOGIN_ORIGIN = 'https://accounts.google.com';

export async function openSession(apiBase) {
  const jar = new Map();
  const origin = new URL(apiBase).origin;

  const remember = (res, url) => {
    if (new URL(url).origin !== origin) return;
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(';');
      const eq = pair.indexOf('=');
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (value) jar.set(name, value);
      else jar.delete(name);
    }
  };
  const cookieHeader = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');

  if (process.env.API_SESSION) {
    jar.set(SESSION, process.env.API_SESSION);
  } else {
    // Início do fluxo OAuth -> provedor -> callback -> "/". Cada salto é um 302.
    let url = `${apiBase}/oauth2/authorization/google`;
    for (let hop = 0; hop < 6; hop++) {
      const res = await fetch(url, {
        redirect: 'manual',
        headers: new URL(url).origin === origin ? { cookie: cookieHeader() } : {},
      });
      remember(res, url);
      const location = res.headers.get('location');
      if (res.status < 300 || res.status >= 400 || !location) {
        if (res.status >= 400) throw new Error(`Login falhou: ${res.status} em ${url}`);
        break;
      }
      const next = new URL(location, url);
      if (next.origin === GOOGLE_LOGIN_ORIGIN) {
        throw new Error(
          'Esta API usa o login real do Google, que um script não consegue fazer.\n' +
            'Entre no app pelo navegador e rode de novo com API_SESSION=<valor do cookie SESSION>.',
        );
      }
      if (next.origin === origin && !next.pathname.startsWith('/api/')) break;
      url = next.toString();
    }
  }

  // Confere o login e recebe o cookie XSRF-TOKEN.
  const me = await fetch(`${apiBase}/me`, { headers: { cookie: cookieHeader() } });
  remember(me, `${apiBase}/me`);
  if (!me.ok) throw new Error(`Sem sessão válida na API (GET /me → ${me.status}).`);

  return async function request(method, path, body) {
    const headers = { 'Content-Type': 'application/json', cookie: cookieHeader() };
    if (method !== 'GET' && jar.has(XSRF)) headers['X-XSRF-TOKEN'] = jar.get(XSRF);
    const res = await fetch(`${apiBase}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    remember(res, `${apiBase}${path}`);
    return res;
  };
}
