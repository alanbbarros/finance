# 0008. Login com Google OIDC no padrão BFF

- **Status:** Aceito (ambientes e hospedagem atualizados pelos ADRs [0017](0017-hospedagem-render.md) e [0019](0019-ambientes-local-e-producao.md): OAuth clients só de dev e produção, num projeto GCP sem faturamento)
- **Data:** 2026-12-08

## Contexto
Hoje a API não tem autenticação. Em produção ela ficará na internet com dados
financeiros reais. O app é single-user, mas a autenticação precisa ser de
verdade.

## Decisão
- Google como provedor OIDC, com Spring Security `oauth2Login`.
- Padrão **BFF (Backend for Frontend)**: o backend faz o fluxo OAuth e guarda
  os tokens; o navegador recebe apenas um cookie de sessão.
  - Cookie `HttpOnly` + `Secure` + `SameSite`.
  - CSRF com `CookieCsrfTokenRepository` + suporte XSRF nativo do Angular.
  - Sessões no Postgres com Spring Session JDBC (sobrevivem ao scale-to-zero
    e a novos deploys).
- **Allowlist**: só a conta do dono (claim `sub`, ou e-mail com
  `email_verified=true`); qualquer outra conta autenticada recebe 403.
- Tela de consentimento em modo "Testing", com o dono como único usuário de
  teste.
- Um OAuth client por ambiente (local, staging, produção).
- Logout funcional (invalida a sessão e apaga o cookie).

## Consequências
- Nenhum token no navegador: um XSS não consegue roubar access token.
- Como o cookie vai automaticamente, CSRF passa a ser obrigatório em toda
  requisição que altera estado.
- No modo "Testing" o Google pode expirar o refresh token em poucos dias; como
  a sessão é nossa e não usamos APIs do Google depois do login, isso não
  afeta o uso.

## Alternativas consideradas
- **SPA com tokens no navegador (PKCE no Angular):** tokens expostos a XSS;
  o próprio rascunho da IETF "OAuth for Browser-Based Apps" recomenda BFF.
- **Cloud Run IAP / Identity Platform:** acopla o login ao GCP e não ensina o
  padrão que o SaaS vai usar.
- **Usuário e senha próprios:** exige armazenamento de senha, recuperação e
  MFA. Mais risco, nenhum ganho.

## Como replicar no SaaS
O BFF continua. Mudam: allowlist vira cadastro de usuários e tenants, entram
outros provedores (Microsoft, e-mail com magic link) e a tela de consentimento
precisa ser publicada e verificada pelo Google.
