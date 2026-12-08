# 0013. Conventional Commits, SemVer e release-please

- **Status:** Aceito
- **Data:** 2026-12-08

## Contexto
Produção precisa de versões identificáveis, changelog e um ponto claro de
"isto vai para produção".

## Decisão
- **Conventional Commits** (`feat:`, `fix:`, `chore:`...) nos títulos de PR
  (merge por squash).
- **SemVer**; o release-please lê os commits, abre o PR de release com
  changelog e, ao ser mergeado, cria a tag e a GitHub Release.
- A release dispara o deploy em produção, com aprovação manual.
- `main` protegida: só entra por PR, com checks obrigatórios.

## Consequências
- O título do PR vira a linha do changelog: precisa ser bem escrito.
- A proteção da `main` e a aprovação manual são gratuitas porque o repositório
  é público (ADR 0014).

## Alternativas consideradas
- **semantic-release:** publica sozinho a cada merge; o release-please
  deixa um PR de release para revisar, melhor para aprender e controlar.
- **Versão manual:** esquecível e sem changelog.

## Como replicar no SaaS
Igual desde o primeiro commit.
