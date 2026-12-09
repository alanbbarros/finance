# 0015. Qualidade local: formatadores, lint e hooks com lefthook

- **Status:** Aceito
- **Data:** 2026-12-08

## Contexto
O repositório mistura Java (Maven) e TypeScript (npm). Sem padrão automático,
o review gasta tempo com estilo e erros simples chegam ao CI (ou à produção).

## Decisão
- Backend: **Spotless** com palantir-java-format (estilo Google com 4
  espaços, o que o código já usava); `mvn verify` falha se algo estiver fora.
- Frontend: **Prettier** (formato) + **ESLint/angular-eslint** (erros e
  acessibilidade). Achados de acessibilidade antigos ficam como aviso com
  catraca (`--max-warnings 64`): o número só pode cair.
- Hooks do Git com **lefthook**: pre-commit (Prettier, ESLint, Spotless e
  gitleaks só nos arquivos em stage) e commit-msg (commitlint).
- Testes em camadas: unitários (`mvn test`, vitest), integração com Postgres
  real (`*IT`, Testcontainers, `mvn verify`) e smoke E2E (Playwright).
- Formatação aplicada num PR próprio; como o merge é por squash, o commit
  desse PR é listado em `.git-blame-ignore-revs`.

## Consequências
- O hook é conveniência, não garantia (`LEFTHOOK=0` pula): o CI repete tudo.
- A primeira passada do Spotless/Prettier reformata o código inteiro; por isso
  ela fica num PR separado, ignorado pelo `git blame`.

## Alternativas consideradas
- **husky + lint-staged:** padrão no mundo Node, mas são dois pacotes, scripts
  de shell e foco em JavaScript. O lefthook é um binário só, independente de
  linguagem, com filtro por glob, execução paralela e re-stage automático
  das correções.
- **Checkstyle no backend:** aponta problemas mas não corrige; o Spotless
  corrige sozinho.

## Como replicar no SaaS
Configurar tudo isso no primeiro commit: formatar código existente depois é
um commit enorme e um `git blame` poluído.

## Errata (2026-12-09)
- A formatação não veio num PR só dela: o squash do PR #2 (`bb278a4`) também
  criou scripts e configuração, como o lint com `--max-warnings 64`. Ignorado
  pelo `git blame`, ele fazia essas linhas aparecerem num commit em que elas
  não existiam. Saiu do `.git-blame-ignore-revs`; só entra lá commit que seja
  apenas formatação.
- O hook de segredos liberava o commit quando não havia gitleaks nem Docker
  rodando, e passava sem varrer nada dentro de um `git worktree`. Desde o ADR
  [0027](0027-ambiente-local-fechado.md) ele varre o conteúdo em stage e
  bloqueia nesses casos.
