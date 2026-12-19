# 0029. Token pessoal de API para integrações sem navegador

- **Status:** Proposto
- **Data:** 2026-12-10
- **Complementa:** [0008](0008-autenticacao-google-oidc-bff.md)

## Contexto
O login do Finance é Google OIDC no padrão BFF (ADR 0008): sessão em cookie
`HttpOnly`, CSRF em toda escrita. O atalho do iPhone (ADR 0030) não tem
navegador, não faz o fluxo OAuth e não guarda cookie. Ele precisa de uma
credencial fixa que possa ir num cabeçalho HTTP.

## Decisão
- **Token pessoal**, gerado na tela de Integrações: 32 bytes aleatórios com
  prefixo `fin_cap_`, exibido **uma vez**. O banco guarda só o SHA-256, um
  prefixo curto para identificar na tela, o escopo, `last_used_at` e
  `revoked_at`.
- **Escopo mínimo:** `capture:create`. O token só cria lançamentos (marcados
  "a revisar", ADR 0028); não lê saldo, lista nem dado nenhum.
- **Cadeia própria no Spring Security** para `/api/capture/**`, antes da
  principal: `STATELESS`, sem CSRF (não há cookie para forjar), só
  `Authorization: Bearer`. O resto da API continua só com a sessão. Nada
  nessa cadeia pode tocar na sessão: com Spring Session JDBC, isso grava uma
  linha no Postgres a cada chamada e acorda o Neon (ADR 0018). Um teste
  prova que nenhuma linha é criada.
- **Regra própria no gitleaks** para o prefixo `fin_cap_`. O repositório não
  tem `.gitleaks.toml`, e nem as regras padrão do gitleaks nem o secret
  scanning do GitHub conhecem esse formato.
- Limite de 60 requisições por hora por token; 401 sem distinguir "não
  existe" de "revogado".

## Consequências
- O token fica salvo no atalho e sincroniza pelo iCloud. Se vazar, o máximo
  que alguém faz é criar lançamentos "a revisar"; você revoga e gera outro.
- Com a regra própria, o hook do gitleaks barra um token colado por engano
  num commit. O secret scanning do GitHub não ajuda aqui: ele reconhece
  formatos de provedores parceiros, e padrão próprio é recurso pago.
- Uma segunda forma de autenticação é mais superfície: testes precisam
  provar que o token não abre nenhuma rota fora de `/api/capture/**`.

## Alternativas consideradas
- **Cookie de sessão copiado para o atalho:** expira (7 dias) e dá acesso
  total à API.
- **OAuth com client credentials:** correto para máquina a máquina, mas
  exige um servidor de autorização que não temos; exagero para um atalho.
- **Assinatura HMAC por requisição:** o Atalhos não calcula HMAC sem
  gambiarra.

## Como replicar no SaaS
Mesmo desenho, um token por usuário e por integração, com escopos e tela de
gestão. É o padrão de "personal access token" de GitHub, Stripe e afins.
