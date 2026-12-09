# CI (GitHub Actions)

O que roda em cada PR, por que existe e como reproduzir localmente.
Decisões de fundo: ADRs [0013](adr/0013-versionamento-e-releases.md)
(release-please, `main` protegida), [0014](adr/0014-visibilidade-do-repositorio.md)
(repo público: CodeQL e proteção grátis) e [0015](adr/0015-qualidade-local-e-hooks.md)
(hooks locais; o CI repete tudo).

## Princípios

- **O CI repete os hooks.** O lefthook é conveniência e pode ser pulado
  (`LEFTHOOK=0`); o CI é a garantia. Nada entra na `main` sem passar aqui.
- **Nomes de job estáveis.** O check obrigatório é o *nome do job*
  (`name:`). Renomear um job sem atualizar o ruleset trava todos os merges
  esperando um check que não existe mais.
- **Sem filtro de caminho** (`paths:`) nos workflows obrigatórios: um workflow
  que não roda nunca reporta o check, e o PR fica preso em "Expected".
- **Ações fixadas por SHA** com a versão em comentário. Tag é mutável: em
  2026 as tags do `trivy-action` foram reapontadas para código malicioso, e
  quem usava `@v0.x` rodou o ataque. O SHA não muda; o Dependabot
  (`github-actions` no `dependabot.yml`) atualiza o SHA e o comentário juntos.
- **Permissões mínimas.** Workflow começa com `contents: read`; só o job que
  precisa escrever ganha mais (ex.: `security-events: write` para SARIF). O
  `release-please` ainda pede escrita até passar a usar o token de um GitHub
  App (seção no fim).
- **`persist-credentials: false`** no checkout: o token não fica gravado no
  `.git/config` para os passos seguintes (que rodam código de dependências).
- **Node pela `.nvmrc`** (24, LTS ativo): uma fonte só para dev, CI e
  Dockerfile (o Dockerfile e o `engines` são atualizados na Fase 2).

## Workflow `CI` (`.github/workflows/ci.yml`)

Roda em todo PR e em todo push na `main`. Um push novo no mesmo PR cancela
a execução anterior.

| Job | O que faz | Por quê | Local |
| --- | --- | --- | --- |
| `backend` | `mvn verify` com Java 21 (Temurin) | Spotless, unitários e integração com Postgres real (Testcontainers; o runner já tem Docker) | `cd backend && mvn verify` |
| `frontend` | `npm ci`, `format:check`, `lint`, `test` (Vitest), `build` | Formato, lint com catraca de avisos, testes da camada de cálculo e o build de produção do Angular | `cd frontend && npm ci && npm run format:check && npm run lint && npm test && npm run build` |
| `gitleaks` | gitleaks no histórico inteiro | Segredo apagado num commit antigo continua no histórico; o hook só olha o que está em stage | `sh scripts/hooks/gitleaks-staged.sh` |

- **Cache:** `setup-java` guarda o `~/.m2` (chave: hash do `pom.xml`) e
  `setup-node` guarda o `~/.npm` (chave: hash do lockfile). O `node_modules`
  não é cacheado de propósito: o `npm ci` o recria do lockfile, o que é
  determinístico e rápido com o `~/.npm` quente.
- **gitleaks pela imagem oficial** (versão + digest), a mesma do hook. A
  `gitleaks-action` exige licença paga para organizações e seria mais uma
  ação de terceiro com acesso ao token.
- **Falhou?** O job `backend` publica os relatórios do surefire/failsafe como
  artefato (`backend-test-reports`, 7 dias).

## Workflow `commitlint` (`.github/workflows/commitlint.yml`)

| Job | O que faz | Por quê |
| --- | --- | --- |
| `commitlint` | Conventional Commits no **título do PR** e nos commits | Com squash, o título vira o commit na `main`; o release-please lê esse commit para decidir a versão e escrever o changelog |

Fica num workflow separado porque também roda quando o título é **editado**:
corrigir o título não precisa repetir build e testes. O título entra no
script por variável de ambiente, nunca interpolado com `${{ }}` no `run:`
(isso permitiria injetar comandos por um título malicioso).

## Smoke E2E (`.github/workflows/e2e.yml`): opcional

Sobe o sandbox (`npm run sandbox`: Postgres + API + Web em Docker, com o seed
fictício) e roda o Playwright (`frontend/e2e`).

**Não é obrigatório**, por três motivos:

1. **Tempo:** builda as duas imagens Docker do zero (Maven + Angular dentro
   do Docker, sem o cache do runner), sobe a stack e instala o Chromium.
   Medido no PR que criou o CI: ~4 min, contra ~1,5 min do job mais lento
   do resto (o tempo do PR quase triplica).
2. **Duplicação:** backend e frontend já são compilados e testados nos jobs
   `backend` e `frontend`; o smoke acrescenta só "as telas abrem com a API de
   verdade".
3. **Instabilidade:** a Fase 2 está trocando os Dockerfiles e o compose por
   uma imagem única. Tornar obrigatório agora prenderia todos os PRs a uma
   peça em mudança.

Como rodar: rótulo **`e2e`** no PR (repete a cada push enquanto o rótulo
estiver lá) ou *Actions > e2e > Run workflow*. Na Fase 6 o smoke passa a
rodar contra a imagem publicada no GHCR (sem build repetido), e aí pode virar
obrigatório.

## Segurança (CodeQL e Trivy)

Chega num PR próprio da Fase 4.

## Dependabot

Chega num PR próprio da Fase 4.

## Checks obrigatórios na `main`

Chega num PR próprio da Fase 4.

## release-please com GitHub App

O workflow `release-please` usa o token de um **GitHub App** em vez do
`GITHUB_TOKEN`.

**Por quê:** tudo o que o `GITHUB_TOKEN` cria (PR, push, tag, release) não
dispara outros workflows, de propósito, para evitar loops. Com ele:

- o PR de release não roda o CI, e com checks obrigatórios fica preso;
- a release criada não dispara o workflow de deploy (Fase 6).

**Por que App e não um token pessoal (PAT):** mesmo o PAT *fine-grained*,
restrito a um repositório, age como você e vale meses (até expirar e quebrar
o release, à espera de rotação manual). O token do App é gerado a cada
execução, vale 1 hora, só neste repositório e só com as permissões pedidas;
os commits e o PR aparecem como o bot do App, não como você.

**Onde ficam as credenciais:** no environment `release` do GitHub, que só a
`main` pode usar (ADR 0021). Um workflow numa branch qualquer não lê a chave.
O client ID não é segredo (vai em *variável*); a chave privada é (vai em
*secret*). Efeito colateral aceito: cada push na `main` registra um
"deployment" no environment `release` (a aba *Deployments* mostra essas
execuções ao lado dos deploys reais da Fase 6).

### Passo a passo (feito pelo dono do repositório)

1. **Criar o App:** GitHub > foto do perfil > *Settings* > *Developer
   settings* > *GitHub Apps* > *New GitHub App*.
   - *GitHub App name:* um nome único, ex. `finance-release-<seu-usuario>`.
   - *Homepage URL:* a URL do repositório.
   - *Webhook:* desmarcar **Active** (o App não recebe eventos).
   - *Repository permissions:* **Contents: Read and write**, **Pull requests:
     Read and write**, **Issues: Read and write**. *Metadata: Read-only* vem
     marcado e é obrigatório. Nada mais.
   - *Where can this GitHub App be installed?* **Only on this account**.
   - *Create GitHub App*.
2. **Gerar a chave:** na página do App (*General*), anotar o **Client ID**
   e, em *Private keys*, clicar em *Generate a private key*. O navegador
   baixa um arquivo `.pem`.
3. **Instalar só neste repositório:** menu lateral *Install App* >
   *Install* na sua conta > **Only select repositories** > `finance` >
   *Install*.
4. **Cadastrar no environment:** no repositório, *Settings* >
   *Environments* > *New environment* > nome **`release`** > *Configure
   environment* (se ele já existir, por exemplo criado sozinho por uma
   execução do workflow, abra-o e confira a regra de branch abaixo).
   - *Deployment branches and tags:* **Selected branches and tags** > *Add
     deployment branch or tag rule* > `main`.
   - *Environment variables* > *Add variable*: nome
     **`RELEASE_APP_CLIENT_ID`**, valor = o Client ID do passo 2.
   - *Environment secrets* > *Add secret*: nome
     **`RELEASE_APP_PRIVATE_KEY`**, valor = o conteúdo inteiro do `.pem`
     (de `-----BEGIN` até `-----END ... KEY-----`).
5. **Apagar o `.pem` local** (e da lixeira). Se precisar de outra chave,
   gere uma nova no App e revogue a antiga.
6. Só então fazer o merge do PR que troca o token. O primeiro push na `main`
   depois disso deve abrir/atualizar o PR de release **com** o CI rodando.

O environment também é criado (e mantido) pelo `setup-repo.sh`; criar pelo
painel antes não conflita.

**Rotação ou vazamento da chave:** *Generate a private key* no App, trocar
o secret, apagar a chave antiga no App. A chave só gera tokens deste App,
que só tem acesso a este repositório.
