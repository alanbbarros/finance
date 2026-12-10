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

Exceção para o Dependabot: o título dos PRs agrupados ("bump the minor-patch
group across 1 directory with 3 updates") passa dos 100 caracteres e não dá
para encurtar pelo `dependabot.yml`. Quando o autor do PR é o
`dependabot[bot]`, o `header-max-length` vira aviso; tipo e escopo continuam
obrigatórios (vêm do `commit-message` do `dependabot.yml`).

## Smoke E2E (`.github/workflows/e2e.yml`): opcional

Builda a imagem de produção (`Dockerfile` na raiz e plataforma da release;
aqui com o cache do buildx do PR) e chama a ação composta
`.github/actions/e2e-smoke`: ela sobe o sandbox com essa imagem pronta
(`SANDBOX_IMAGE=<imagem> npm run sandbox`: Postgres com o seed fictício +
OIDC de mentira) e roda o Playwright (`frontend/e2e`).

**Nas condições do Render Free:** com `SANDBOX_IMAGE`, o
`docker-compose.smoke.yml` entra por cima do sandbox, usa só a imagem do
Docker local (sem build e sem pull) e limita o app a 0,1 CPU e 512 MB, sem
swap (ADR 0019). Imagem que não cabe nos 512 MB morre aqui (`OOMKilled` nos
logs do job), não em produção. Por isso o Playwright roda com 1 worker no CI.

**O mesmo smoke roda na release**, contra a imagem que vai para o GHCR,
antes do push (seção CD abaixo). O rótulo `e2e` num PR exercita exatamente
esse caminho (ação, script e compose) antes de ele chegar a uma release.

**Login no E2E:** o sandbox troca o Google por um provedor OIDC de mentira
(`mock-oauth2-server`, em `docker-compose.sandbox.yml`) que aprova direto o
dono fictício. O Playwright faz o login uma vez pelo botão (projeto `setup`,
`e2e/auth.setup.ts`) e os outros testes reaproveitam o cookie de sessão. O
fluxo testado é o real: redirect, code, troca por token e validação do
`id_token` pelo Spring. Só o provedor é falso, e nada dele entra na imagem de
produção.

**Não é obrigatório no PR**, por dois motivos:

1. **Tempo:** builda a imagem (Maven + Angular dentro do Docker), sobe a
   stack com 0,1 CPU (a API leva ~1,5 min para responder) e instala o
   Chromium. Bem mais que o job mais lento do resto (~1,5 min).
2. **Duplicação:** backend e frontend já são compilados e testados nos jobs
   `backend` e `frontend`; o smoke acrescenta só "as telas abrem com a API de
   verdade, na imagem de produção".

A garantia fica na release: imagem que não passa no smoke não é publicada.
Para não descobrir lá, use o rótulo em PR que mexa no `Dockerfile`, no
sandbox, na ação `e2e-smoke`, no login ou nas telas.

Como rodar: rótulo **`e2e`** no PR (repete a cada push enquanto o rótulo
estiver lá) ou *Actions > e2e > Run workflow*. Localmente, o mesmo smoke da
release (com o sandbox `finance-sandbox` livre; 1 worker, como no CI, porque
com 0,1 CPU navegadores em paralelo estouram o timeout):

```bash
docker build -t finance:e2e .
SANDBOX_IMAGE=finance:e2e npm run sandbox
(cd frontend && npx playwright test --workers=1)
npm run sandbox:down
```

## Segurança (CodeQL e Trivy)

Os dois rodam em PR, na `main` e toda segunda-feira (ameaça nova aparece sem
commit nosso). Os resultados ficam em *Security > Code scanning*.

| Workflow / job | O que faz | Por quê |
| --- | --- | --- |
| `CodeQL` / `codeql (java-kotlin)`, `codeql (javascript-typescript)`, `codeql (actions)` | Análise estática (SAST): fluxo de dados de entrada não confiável até SQL, HTML, shell etc. | Pega vulnerabilidade no **nosso** código; grátis em repo público (ADR 0014) |
| `Trivy` / `trivy` | Modo `fs` com `vuln` + `misconfig`: CVEs nas dependências (`package-lock.json`, `pom.xml`) e configuração insegura em Dockerfiles | Pega vulnerabilidade no código **dos outros** e em IaC |

- **CodeQL com `build-mode: none`:** analisa o fonte sem compilar. No Java
  evita um segundo `mvn` (o job `backend` já compila), com perda pequena de
  precisão. A linguagem `actions` analisa os próprios workflows.
- **Trivy falha só em HIGH/CRITICAL com correção disponível**
  (`ignore-unfixed`). Sem correção, o PR não tem o que fazer. O SARIF tem
  exatamente o que reprova o job e é publicado também quando ele falha. CVEs
  de dependência sem correção ou de severidade menor aparecem nos alertas do
  Dependabot (*Security > Dependabot*), não aqui.
- **`fs` + `config` numa passada:** o modo `config` é o `fs` restrito ao
  scanner `misconfig`; rodar os dois scanners juntos lê o repositório uma vez.
- **Scan da imagem** (pacotes do sistema operacional e jars da imagem final)
  roda no workflow `deploy`, antes de publicar no GHCR, com a mesma política
  (seção CD abaixo).
- **Por que o Trivy ainda não é obrigatório:** na `main` de hoje ele acha
  CVEs HIGH no Angular (corrigidas a partir da 21.2.25) e no driver JDBC do
  Postgres (42.7.10, vindo do Spring Boot 4.0.6; corrigido na 42.7.12), que
  entram com os PRs agrupados do Dependabot, e `DS-0002` (container rodando
  como root) nos dois Dockerfiles, que a Fase 2 está reescrevendo. Ele entra na lista de checks
  obrigatórios quando a `main` estiver limpa; obrigar antes travaria todo PR
  por um problema que o PR não causou.
- **Falso positivo ou risco aceito:** registrar no `.trivyignore` (na raiz)
  com o ID, o motivo e uma data de revisão, nunca baixar a severidade
  do workflow.

## Dependabot

Configuração em `.github/dependabot.yml`. Ecossistemas: npm (`/frontend` e
`/`), Maven (`/backend`), GitHub Actions (workflows e as ações compostas de
`.github/actions/`), imagens base dos Dockerfiles e o compose. Agenda: toda segunda, 06:00 (Brasília). O ecossistema Docker não
tem grupo `security`: o banco de advisories não cobre tags de imagem (CVE da
imagem é papel do scan de imagem do Trivy, no workflow `deploy`).

| Grupo | O que junta | Quando |
| --- | --- | --- |
| `security` | Todas as correções de segurança do ecossistema | Assim que o alerta aparece |
| `minor-patch` | Todas as atualizações minor e patch | Semanal |
| `angular` | Major do Angular (pacotes que precisam andar juntos) | Semanal |
| `actions` | Todas as Actions, major incluído (fixadas por SHA, só rodam no CI) | Semanal |
| sem grupo | Cada major (fora Angular e Actions), num PR próprio | Semanal |

- **Por que agrupar:** sem grupos, cada pacote vira um PR (a `main` chegou a
  ter ~23 abertos), cada um rodando o CI inteiro e conflitando com os outros
  no lockfile. Agrupado, é um PR por ecossistema por semana.
- **Por que major separado:** quebra compatibilidade e pede leitura do
  changelog; misturado com 30 patches, ninguém lê.
- **Imagens base sem major** (`ignore` de `semver-major`): Java 21 → 25 ou
  Postgres 17 → 18 é decisão deliberada (e às vezes ADR), não PR automático.
- **`cooldown` de 5 dias:** versão nova só é proposta depois de 5 dias
  publicada. Pacote legítimo sequestrado costuma ter a versão maliciosa
  descoberta e retirada nesse prazo. Correções de segurança não esperam.
- **Prefixo de commit = o que vai para produção.** Dependência de runtime
  (npm do `/frontend`, Maven, imagem base) usa `fix(deps)`: o release-please
  gera uma versão patch e o deploy leva a correção para produção. Sem isso,
  uma correção de segurança mergeada como `build` ficaria parada na `main`
  até o próximo `feat`/`fix`. Dev-dependency e ferramentas da raiz usam
  `build(deps-dev)`/`build(deps)`, e as Actions `ci(deps)`: tipos ocultos no
  changelog, sem release (`release-please-config.json`).
- **Ações fixadas por SHA:** o Dependabot atualiza o SHA e o comentário
  `# vX.Y.Z` juntos.

## CD: workflow `deploy` (`.github/workflows/deploy.yml`)

Leva a release para produção (ADRs 0013, 0019, 0020 e 0026). O passo a passo
de operação (aprovar, rollback, falhas) está em [runbook.md](runbook.md); a
infraestrutura, em [deploy.md](deploy.md).

| Job | O que faz | Permissões |
| --- | --- | --- |
| `prepare` | Valida a tag (`vX.Y.Z`, existente, commit contido na `main`) e decide o que roda | `contents: read` |
| `image` | Build `linux/amd64` sem cache, carregado no runner, **Trivy da imagem**, exporta a imagem como artefato (7 dias) e anota o id dela | `contents: read`, `security-events: write` (SARIF) |
| `smoke` | Carrega o artefato, confere o id e roda o **smoke E2E** (`.github/actions/e2e-smoke`): sandbox com seed fictício, 0,1 CPU e 512 MB | `contents: read` |
| `publish` | Carrega o artefato, confere o id e faz o push no GHCR com as tags `X.Y.Z` e `sha-<commit>` | `packages: write`, só neste job |
| `deploy` | Environment `production` (sua aprovação), deploy hook do Render com a imagem **pelo digest**, espera `/api/actuator/info` mostrar a versão, smoke só de leitura | `contents: read`; o hook vem do environment |

- **Gatilho:** `release: published`. A release é criada pelo token do
  GitHub App do release-please; se fosse pelo `GITHUB_TOKEN`, este workflow
  nunca dispararia. `workflow_dispatch` serve para publicar sem deploy (a
  primeira imagem, antes de existir o serviço) e para rollback (deploy de uma
  tag já publicada, sem build).
- **Scan antes do push:** imagem reprovada não chega ao GHCR, então nem o
  Render nem um rollback conseguem usá-la. Mesma política do `trivy.yml`
  (HIGH/CRITICAL com correção); só o scanner `vuln`, porque o de segredos
  acusa chaves de teste dentro de jars de terceiros e travaria deploy por
  falso positivo (o gitleaks e a `.dockerignore` por lista de permissão
  cobrem segredos nossos).
- **Digest, não tag:** o Render guarda a referência usada em cada deploy. Com
  o digest, o rollback pelo painel volta exatamente para a mesma imagem, mesmo
  que alguém republique a tag.
- **Por que esperar a versão, e não só o liveness:** o Render só troca o
  tráfego quando a versão nova passa no health check; até lá a anterior
  responde `UP`. A imagem leva a versão em `INFO_APP_VERSION` (build-arg
  `APP_VERSION` do `Dockerfile`), exposta em `/api/actuator/info`. Num
  redeploy da mesma versão o número não muda; por isso o info também traz um
  id sorteado a cada subida (`instance.id`), anotado antes do hook, e a espera
  exige um id diferente.
- **Não é check de PR:** roda só com release ou à mão, então não entra no
  ruleset.
- **Smoke E2E antes do push** (ADR 0019, no lugar do staging): a imagem que
  passou no scan sobe no sandbox (Postgres com o seed fictício, OIDC de
  mentira) com os limites do Render e passa pelo Playwright. Falhou, nada vai
  para o GHCR e o deploy não acontece. É a mesma ação do rótulo `e2e` dos
  PRs, com os testes e o sandbox do commit da tag.
- **Por que três jobs para a imagem:** o smoke roda `npm ci` e o Playwright
  (código de dependências) no runner. Num job com `packages: write`, um
  pacote comprometido poderia ler o token e publicar outra imagem. Por isso
  só o `publish` pode publicar, e nele não roda código de terceiros fora das
  ações fixadas. A imagem passa entre os jobs como artefato, e o `smoke` e o
  `publish` conferem que o id dela (hash do conteúdo) é o que saiu do build.
- **Build só no run da própria tag** (a release, ou *Run workflow* com *Use
  workflow from* = a tag): o `prepare` recusa *build* a partir da `main`. O
  smoke roda código de dependências, que consegue gravar no cache do Actions
  do run; num run da `main`, esse cache seria lido por todos os workflows
  (*cache poisoning*). No run da tag, só a própria tag o lê. Tags anteriores
  a este fluxo (até a 0.3.1) rodam o workflow delas, sem o smoke.
- **Build da release sem cache:** sem `cache-from`/`cache-to` no buildx e com
  o cache do Trivy desligado. Num *re-run*, o cache da tag pode ter sido
  escrito pelo smoke; e o `apk upgrade` do `Dockerfile` precisa rodar de novo
  a cada release. Custa alguns minutos de build.
- **Re-run:** o artefato da imagem fica 7 dias. Falha instável no `smoke` ou
  `denied` no `publish`: *Re-run failed jobs* nesse prazo reusa a mesma
  imagem; depois disso, *Re-run all jobs* builda de novo.

## Checks obrigatórios na `main`

O ruleset `main` (criado por `infra/github/setup-repo.sh`) exige que estes
checks passem antes do merge:

`backend`, `frontend`, `gitleaks`, `commitlint`, `codeql (java-kotlin)`,
`codeql (javascript-typescript)`, `codeql (actions)`.

- **O check é o nome do job.** Renomeou um job? Atualize `DEFAULT_CHECKS` no
  script e rode de novo; senão todo PR fica esperando um check que não vem.
- **Só vale se vier do GitHub Actions** (`integration_id` 15368). Sem isso,
  qualquer integração com acesso de escrita poderia marcar `backend` como
  verde por conta própria.
- **Branch atualizada** (`strict`): o PR precisa estar em dia com a `main`
  (botão *Update branch*), para o CI ter testado exatamente o que vai entrar.
- **Fora da lista:** `trivy` (até a `main` ficar sem achados) e `e2e smoke`
  (opcional). Para incluir o Trivy depois, acrescente `trivy` ao
  `DEFAULT_CHECKS` e rode o script.
- **Ordem de ativação:** rodar o script só depois que os workflows de CI e
  CodeQL estiverem na `main` **e** o release-please usar o GitHub App (seção
  abaixo). PR aberto com o `GITHUB_TOKEN` não dispara workflows; o PR de
  release ficaria preso sem os checks. O script confere as duas coisas e
  aborta antes de mudar qualquer configuração (`FORCE=1` pula a conferência).

```bash
bash infra/github/setup-repo.sh alanbbarros/finance
```

O script é idempotente: atualiza o ruleset existente e o rótulo `e2e` em vez
de duplicar.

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
