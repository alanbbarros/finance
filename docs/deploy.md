# Deploy: infraestrutura de produção (feito uma vez)

Como criar e conferir a infraestrutura do Finance: Neon (banco), GHCR
(imagens) e Render (app). O deploy de cada release e o rollback estão em
[runbook.md](runbook.md). Decisões de fundo: ADRs
[0016](adr/0016-custo-zero-sem-cartao.md) (sem cartão),
[0017](adr/0017-hospedagem-render.md) (Render),
[0018](adr/0018-banco-neon-sem-conexao-ociosa.md) (Neon),
[0020](adr/0020-imagens-ghcr-e-deploy-hook.md) (GHCR e deploy hook) e
[0021](adr/0021-segredos-render-e-github-environments.md) (segredos).

Regras deste guia:

- **Nenhum cartão em nenhum serviço** (ADR 0016). Se um cadastro pedir
  cartão, **pare ali** e registre no roadmap; não cadastre "só para validar".
- Contas, aceite de termos e valores secretos são sempre seus. Os scripts em
  `infra/` só automatizam o que vem depois, leem segredos do ambiente ou
  perguntam sem eco, e nunca gravam nada no repositório.
- Segredo nunca vai para chat, issue, commit ou print de tela.

## Limites dos planos gratuitos

Conferidos em **2026-12-09** nas páginas oficiais. Planos gratuitos mudam sem
aviso: reconfira antes de criar cada recurso e uma vez por ano (ADR 0016).

| Serviço | Limite que importa aqui | Fonte |
| --- | --- | --- |
| Render Free (web service) | 512 MB e 0,1 CPU; hiberna após 15 min sem tráfego de entrada; **750 h por workspace por mês** (acabou, todos os serviços Free do workspace ficam suspensos até o mês virar); pode reiniciar a qualquer momento; sem shell nem disco persistente | [render.com/docs/free](https://render.com/docs/free) |
| Render Free (sem forma de pagamento) | Acabou a banda de saída, os serviços Free são suspensos até o mês virar; acabaram os minutos de pipeline, builds novos param (a imagem pronta do GHCR não usa build do Render) | [render.com/docs/free](https://render.com/docs/free) |
| Render (imagem pronta) | Imagem `linux/amd64`; imagem pública não precisa de credencial; serviço de imagem **não** faz deploy sozinho quando a tag muda (o deploy hook faz) | [render.com/docs/deploying-an-image](https://render.com/docs/deploying-an-image) |
| Render (deploy hook) | `imgURL` troca só a tag ou o digest da imagem do serviço; host e repositório têm de ser os mesmos | [render.com/docs/deploy-hooks](https://render.com/docs/deploy-hooks) |
| Render (health check) | Deploy só recebe tráfego quando o health check responde 2xx/3xx em até 5 s; se não acontecer em **15 min**, o deploy é cancelado e a versão anterior continua no ar | [render.com/docs/health-checks](https://render.com/docs/health-checks) |
| Neon Free | **100 CU-h por projeto por mês** (acabou, o compute do projeto fica suspenso até o mês virar); suspende após 5 min sem atividade (não dá para desligar); **1 GB de storage por projeto**; 5 GB de transferência por projeto por mês; restauração a um ponto no tempo de até 6 h; 10 branches por projeto | [neon.com/docs/introduction/plans](https://neon.com/docs/introduction/plans) |
| GHCR | Grátis para pacotes públicos; imagem nova nasce **privada**; publicada por workflow com `GITHUB_TOKEN`, fica ligada ao repositório | [docs.github.com: billing](https://docs.github.com/en/billing/concepts/product-billing/github-packages), [docs.github.com: Container registry](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry) |

O que isso define na configuração:

- **Um único serviço Free no workspace do Render** (sempre acordado: até
  744 h de 750 h). Nada de staging nem serviço de teste no mesmo workspace
  (ADR 0019).
- **Neon com compute fixo em 0,25 CU**: 100 CU-h = 400 h ligadas por mês. Com
  autoscaling até 2 CU, um pico gastaria a cota 8x mais rápido. Como o app só
  toca no banco quando é usado (ADR 0018), o normal é ficar bem abaixo.
- **Imagem pública** no GHCR: o Render puxa sem credencial, e a imagem não
  tem segredo nenhum (a configuração vem do ambiente).

## Ferramentas locais

Além das de [prerequisitos.md](prerequisitos.md): `jq` e `curl` (o Git Bash
já traz o `curl`). O `neonctl` roda pelo `npx`, sem instalar.

```powershell
winget install --id jqlang.jq -e
```

Os comandos abaixo são para o **Git Bash**, na raiz do repositório.

## Ordem

| # | Passo | Quem | Depende de |
| --- | --- | --- | --- |
| 1 | Contas Neon e Render | você | - |
| 2 | Projeto Neon (`infra/neon/setup.sh`) | script, rodado por você | 1 |
| 3 | Primeira imagem no GHCR e visibilidade pública | workflow + você | release com o login (Fase 3) e o workflow de deploy (Fase 6) |
| 4 | Dados reais no Neon (opcional agora) | script, só com OK | 2; **antes** do passo 5 ([runbook.md](runbook.md#go-live)) |
| 5 | Serviço no Render (`infra/render/setup.sh`) | script, rodado por você | 2, 3 |
| 6 | OAuth client de produção no Google | você | 5 (precisa da URL) |
| 7 | Environment `production` no GitHub | script + você | 5 |
| 8 | Verificação final | você | todos |

**Por que a release com login primeiro:** o serviço do Render fica público na
internet assim que é criado. Antes do login (Fase 3, PR #60), qualquer pessoa
com a URL veria e gravaria lançamentos. Não crie o serviço com uma imagem sem
login.

**Por que os dados reais antes do Render:** as migrations do Flyway inserem
categorias com ids aleatórios. Se o app subir antes no Neon, o banco deixa de
estar vazio e a restauração do dump local conflita. O script de migração
exige o banco vazio e para se não estiver.

## 1. Contas

1. **Neon:** <https://console.neon.tech/signup>, entrar com a conta do GitHub
   ou do Google. Plano **Free**. Ative 2FA se o login for por e-mail e
   senha.
2. **Render:** <https://dashboard.render.com/register>, entrar com o GitHub.
   Workspace pessoal, sem forma de pagamento. *Account Settings* >
   *Two-Factor Authentication*: ativar.

Conferir: nenhuma das duas mostra cartão em *Billing*.

## 2. Projeto Neon

```bash
npx -y neonctl@9.15.3 auth          # abre o navegador para autorizar o CLI
bash infra/neon/setup.sh            # cria o projeto ou mostra o existente
```

O script cria o projeto `finance` em `aws-us-east-1` (N. Virginia, junto do
Render), Postgres 17 (o mesmo do `docker-compose.yml`, para a migração dos
dados não precisar de conversão), banco `finance`, role `finance_app` (dono do
banco e das tabelas: é com ele que o app conecta e o Flyway migra) e compute
fixo de 0,25 CU. Rodar de novo não cria nada.

Conferir no painel do Neon (o script imprime o link):

- *Settings* > *General*: região **AWS US East 1 (N. Virginia)**, Postgres 17;
- *Branches* > `main` > *Computes*: tamanho **0.25 CU**, sem faixa de
  autoscaling, *Scale to zero* após 5 min;
- *Roles*: `finance_app`.

A senha do role não aparece na tela: o modo `--env` do script a entrega
direto para o script do Render (passo 5).

## 3. Primeira imagem no GHCR

A imagem é publicada pelo workflow de deploy (Fase 6, [runbook.md](runbook.md))
quando uma release é criada. Para a primeira vez, antes de existir serviço no
Render: *Actions* > *deploy* > *Run workflow* com *Use workflow from* = a tag
da release (ex.: `v0.3.0`; build só roda a partir da própria tag, ver
[ci.md](ci.md#cd-workflow-deploy-githubworkflowsdeployyml)), a mesma tag no
campo *tag*, **build marcado** e **deploy desmarcado** (só publica).

Pacote novo no GHCR nasce **privado**. Depois da primeira publicação:

1. <https://github.com/alanbbarros?tab=packages> > `finance` > *Package
   settings*.
2. *Danger Zone* > *Change visibility* > **Public** > digitar o nome e
   confirmar.
3. Na mesma página, *Manage Actions access*: o repositório `finance` deve
   aparecer com papel **Write** (o vínculo vem automático quando o workflow
   publica com o `GITHUB_TOKEN`).

Conferir, sem login (simula o Render puxando a imagem):

```bash
docker logout ghcr.io
docker manifest inspect ghcr.io/alanbbarros/finance:0.3.0 >/dev/null && echo pública
```

## 4. Dados reais (opcional neste momento)

Se for levar os dados do Postgres local para produção, faça **agora**, antes
do passo 5: procedimento e script em [runbook.md](runbook.md#go-live). Exige
OK explícito e o banco do Neon vazio. Se preferir subir o app com o banco
vazio primeiro, saiba que migrar depois exige recriar o banco no Neon (o
runbook explica).

## 5. Serviço no Render

1. *Account Settings* > *API Keys* > *Create API Key*. Nome: `finance-setup`.
   Copie o valor (ele só aparece uma vez).
2. No Git Bash, sem a key no histórico do shell:

   ```bash
   read -rsp 'RENDER_API_KEY: ' RENDER_API_KEY && export RENDER_API_KEY && echo
   eval "$(bash infra/neon/setup.sh --env)"   # URL, usuário e senha do banco
   IMAGE_TAG=0.3.0 bash infra/render/setup.sh
   ```

   O script pergunta o que não estiver no ambiente: `GOOGLE_CLIENT_ID`,
   `GOOGLE_CLIENT_SECRET` (sem eco) e `APP_OWNER_EMAIL` (o e-mail da sua conta
   Google, a única que entra). Nesta primeira vez o OAuth client de produção
   ainda não existe (ele precisa da URL do serviço): responda `pendente` nos
   dois `GOOGLE_*`. O app sobe, e o login só funciona depois do passo 6.

O que o script faz (idempotente; `DRY_RUN=1` mostra sem chamar a API):

- **Environment Group `finance-prod`** (ADR 0021) com `SPRING_PROFILES_ACTIVE=prod`,
  `PORT=8080` (a porta em que a imagem escuta; o padrão do Render é 10000),
  `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`,
  `SPRING_DATASOURCE_PASSWORD`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` e
  `APP_OWNER_EMAIL`;
- **web service `finance`**: imagem `ghcr.io/alanbbarros/finance:<IMAGE_TAG>`,
  plano **Free**, região **Virginia**, health check em
  `/api/actuator/health/liveness` (não toca no banco, ADR 0018), auto-deploy
  desligado (o deploy vem da release);
- liga o grupo ao serviço e dispara um deploy. O Render já tenta um deploy
  na criação, antes do grupo estar ligado: se esse primeiro falhar por falta
  de variável, é esperado; o seguinte sobe com o grupo.

Variáveis cadastradas à mão no grupo `finance-prod` (*Environment Groups* >
`finance-prod` > *Edit*), fora do script. Rodar o script de novo não as
apaga: ele grava uma variável por vez. Valem a partir do próximo deploy.

| Variável | O que é | Detalhes |
| --- | --- | --- |
| `HEALTHCHECKS_PING_KEY` | Ping key do projeto no Healthchecks.io (segredo). Vazia = rotinas diárias sem aviso | [runbook.md](runbook.md#rotinas-diárias-e-healthchecksio) |

Conferir no painel do Render:

- o serviço mostra **Free** e **Virginia (US East)**;
- *Environment*: o grupo `finance-prod` aparece em *Linked Environment
  Groups*;
- *Events*: o último deploy termina em **Deploy live** (a subida da JVM em
  0,1 CPU leva de 1 a 3 min);
- `curl -s https://<url>/api/actuator/health/liveness` responde
  `{"status":"UP"}`.

## 6. OAuth client de produção

Com a URL do serviço (ex.: `https://finance-xxxx.onrender.com`):

1. <https://console.cloud.google.com/auth/clients>, no projeto **sem
   faturamento** do Finance (ADR 0016) > *Create client*.
2. *Application type:* **Web application**. *Name:* `finance-prod`.
3. *Authorized redirect URIs:* `https://<url>/api/login/oauth2/code/google`
   (exatamente, com `/api`). *Authorized JavaScript origins:* nenhum
   (o login é feito pelo backend, padrão BFF, ADR 0008).
4. *Create*: copie o *Client ID* e o *Client secret*.
5. *Audience*: se o app estiver em **Testing**, o seu e-mail precisa estar em
   *Test users*.
6. Atualize o Render (Enter mantém os outros valores) e faça o deploy:

   ```bash
   IMAGE_TAG=0.3.0 bash infra/render/setup.sh
   ```

   Variável nova só vale depois de um deploy (o *Restart* do Render reaproveita
   a configuração antiga, ADR 0021); o script já dispara o deploy.

Conferir: abrir a URL, *Entrar com Google* com a sua conta entra; com outra
conta Google é recusado.

## 7. Environment `production` no GitHub

O workflow de deploy chama o deploy hook do Render, guardado no environment
`production`, que exige a sua aprovação a cada deploy (ADRs 0019 e 0020).

1. Crie o environment e a regra de aprovação (idempotente):

   ```bash
   bash infra/github/setup-repo.sh alanbbarros/finance
   ```

2. No Render, serviço `finance` > *Settings* > *Deploy Hook*: copie a URL.
3. Cadastre (o `gh` lê o valor sem eco; nada vai para o histórico):

   ```bash
   gh secret set RENDER_DEPLOY_HOOK_URL --env production --repo alanbbarros/finance
   gh variable set PRODUCTION_URL --env production --repo alanbbarros/finance \
     --body https://<url>
   ```

4. Revogue a API key do Render (*Account Settings* > *API Keys* > *Delete*).
   O deploy só usa o hook. Para rodar `infra/render/setup.sh` de novo, crie
   outra.

Conferir:

```bash
gh api repos/alanbbarros/finance/environments/production \
  --jq '{reviewers: [.protection_rules[] | select(.type=="required_reviewers") | .reviewers[].reviewer.login], branches: .deployment_branch_policy}'
gh secret list --env production --repo alanbbarros/finance     # RENDER_DEPLOY_HOOK_URL
gh variable list --env production --repo alanbbarros/finance   # PRODUCTION_URL
```

## 8. Verificação final

- [ ] Neon em `aws-us-east-1`, Postgres 17, 0,25 CU fixo.
- [ ] Imagem pública: `docker manifest inspect` sem login funciona.
- [ ] Render: Free, Virginia, grupo `finance-prod` ligado, último deploy
      *live*.
- [ ] `/api/actuator/health/liveness` = `UP`; `/api/actuator/info` mostra a
      versão da release.
- [ ] `/api/actuator/health/readiness` = `UP` (consulta o banco: rode à mão,
      nunca em monitor, ADR 0018).
- [ ] Login com a sua conta Google entra; outra conta é recusada.
- [ ] Environment `production` com você como revisor obrigatório; secret e
      variável cadastrados; API key do Render revogada.
- [ ] Na primeira semana: consumo de CU-h no painel do Neon (*Billing* >
      *Usage*) compatível com o uso real (ADR 0018).

Backup (role só leitura, Backblaze B2) e monitoramento (UptimeRobot,
Healthchecks.io, Sentry) são da Fase 8: [backup.md](backup.md), a seção
[Sentry](#sentry) abaixo e o roadmap.

## Sentry

Erros do backend e do navegador vão para o Sentry (plano Developer, gratuito,
ADR 0023), em **dois projetos** da mesma organização, cada um com o seu DSN:

| Variável | Projeto no Sentry | Quem usa |
| --- | --- | --- |
| `SENTRY_DSN` | Spring Boot (backend) | o SDK Java, na subida do app |
| `SENTRY_FRONTEND_DSN` | Angular (navegador) | o backend, que entrega ao Angular em `/api/client-config` (público: erro na tela de login também chega) |
| `SENTRY_ENVIRONMENT` | os dois | `production`; sem a variável, fica `local` |

- **Release:** a versão do pom, a mesma da imagem e de `/api/actuator/info`,
  igual nos dois projetos. Não há variável para ela.
- **Vazio = desligado:** sem `SENTRY_DSN` o SDK Java não liga; sem
  `SENTRY_FRONTEND_DSN` o Angular nem baixa o SDK. Dev, sandbox, CI e E2E
  não mandam nada.
- **Privacidade:** o filtro do app (`SentryScrubber` no backend,
  `sentry-privacy.ts` no frontend) troca valores, e-mails, CPFs e o nome de
  quem está logado por marcadores e descarta usuário, IP, cookies, corpos e
  query strings. O frontend não usa tracing nem Session Replay.
- **O DSN do frontend é público** por natureza (vai para o navegador e só
  permite enviar eventos). Mesmo assim, os dois DSNs ficam só no Render,
  nunca no repositório.

Passo a passo (você):

1. <https://sentry.io/signup/>, plano **Developer**, sem cartão. Ative 2FA.
2. Crie dois projetos: plataforma **Spring Boot** (ex.: `finance-api`) e
   **Angular** (ex.: `finance-web`). Em cada um, *Settings* > *Client Keys
   (DSN)*: copie o DSN.
3. Em cada projeto, *Settings* > *Security & Privacy*: ligue *Data
   Scrubber*, *Use Default Scrubbers* e *Prevent Storing of IP Addresses*.
   É a segunda camada; a primeira é o filtro do app.
4. No Render, *Environment Groups* > `finance-prod`: adicione
   `SENTRY_DSN`, `SENTRY_FRONTEND_DSN` e `SENTRY_ENVIRONMENT=production`. O
   `infra/render/setup.sh` não gerencia essas três e não as apaga ao rodar
   de novo (grava variável por variável).
5. Faça um **deploy**, não *Restart* (ADR 0021): [Repetir um
   deploy](runbook.md#repetir-um-deploy). O Sentry do navegador exige uma
   imagem com o `/api/client-config`; numa release anterior, só o backend
   reporta.

Conferir:

```bash
curl -s https://<url>/api/client-config
# {"sentry":{"dsn":"https://...","environment":"production","release":"X.Y.Z"}}
```

No navegador, com o app aberto, rode no console
`setTimeout(() => { throw new Error('teste do Sentry') })`: o erro deve
aparecer no projeto Angular, com a release e o environment acima.

**Próximo passo possível:** enviar os source maps do build para o Sentry,
para a pilha do erro apontar o TypeScript e não o bundle minificado. Exige
um token de upload no CI e gerar os mapas no build de produção; fica fora
por enquanto.

## Troca de segredos

Procedimento sem queda no ADR [0021](adr/0021-segredos-render-e-github-environments.md):
gerar o novo, fazer **deploy** (não restart), confirmar o uso e só depois
revogar o antigo. Para o banco, o novo valor entra com
`bash infra/render/setup.sh` (Enter nos que não mudam).

Deploy hook vazou: *Settings* > *Deploy Hook* > *Regenerate* no Render e
`gh secret set RENDER_DEPLOY_HOOK_URL --env production` de novo.
