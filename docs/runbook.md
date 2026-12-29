# Runbook de produção

O que fazer a cada release, quando algo dá errado e como voltar atrás.
Infraestrutura (feita uma vez): [deploy.md](deploy.md). Decisões de fundo:
ADRs [0013](adr/0013-versionamento-e-releases.md) (releases),
[0019](adr/0019-ambientes-local-e-producao.md) (sem staging),
[0020](adr/0020-imagens-ghcr-e-deploy-hook.md) (GHCR e deploy hook) e
[0026](adr/0026-migrations-compativeis-e-rollback.md) (migrations e
rollback).

## Deploy de uma release

```text
merge do PR do release-please
  -> tag vX.Y.Z + GitHub Release (token do GitHub App)
  -> workflow deploy (.github/workflows/deploy.yml)
       prepare  confere a tag (vX.Y.Z, commit na main)
       image    build linux/amd64 -> Trivy da imagem -> artefato
       smoke    a mesma imagem no sandbox (seed fictício, 0,1 CPU, 512 MB)
                -> Playwright
       publish  push no GHCR (tags X.Y.Z e sha-<commit>)
       deploy   espera SUA aprovação (environment production)
                -> deploy hook do Render com a imagem pelo digest
                -> espera /api/actuator/info mostrar X.Y.Z
                -> smoke só de leitura
```

1. **Antes de mergear o PR de release**, leia o changelog. Se algum PR da
   release mudou o schema (arquivo novo em
   `backend/src/main/resources/db/migration/`), faça o
   [ensaio de migration e rollback](#ensaio-de-migration-e-rollback) antes de
   aprovar o deploy.
2. Mergeie o PR de release. O workflow `deploy` começa sozinho.
3. Quando o job `deploy` mostrar *Waiting*: no run, *Review deployments* >
   marque `production` > *Approve and deploy*. O pedido fica aberto até 30
   dias; aprovar depois não tem problema.
4. O job termina verde quando a versão nova está no ar e passou no smoke. O
   resumo do run mostra a imagem (digest) e cada verificação.

Antes da sua aprovação, a imagem já passou pelo Trivy e pelo **smoke E2E**
(job `smoke`): o Playwright entra pelo login, abre cada tela e grava e apaga
um cartão, num Postgres com dados fictícios e com os limites do Render (0,1
CPU e 512 MB). Se um dos dois falha, a imagem não chega ao GHCR e não há o
que aprovar.

O smoke (ADR 0026) confere, contra a URL de produção:

| Verificação | Por quê |
| --- | --- |
| `/api/actuator/info` com a versão da release | Prova que a versão **nova** está no ar: o Render só troca o tráfego quando ela passa no health check, e até lá a anterior continua respondendo `UP` |
| liveness `UP` | Processo de pé (é também o health check do Render) |
| readiness `UP` | O app fala com o Neon (uma consulta; nunca em monitor periódico, ADR 0018) |
| `/` contém `<app-root` | O Angular está sendo servido |
| `/api/cards` sem login = `401` | A API continua fechada (ADR 0008); pega um rollback acidental para uma versão anterior ao login |

### Ensaio de migration e rollback

Obrigatório em release que muda o schema (ADRs 0018 e 0026). Usa um
**branch do Neon** criado a partir da produção, que vive só durante o
ensaio. Comandos no Git Bash, com `NEONCTL="npx -y neonctl@9.15.3"`:

```bash
$NEONCTL branches create --project-id "$NEON_PROJECT_ID" --name ensaio-vX.Y.Z --parent main
$NEONCTL connection-string ensaio-vX.Y.Z --project-id "$NEON_PROJECT_ID" \
  --role-name finance_app --database-name finance
```

1. Suba a **imagem nova** apontando para o branch, no perfil padrão (cookie
   sem `Secure`, para funcionar em `http://localhost`) e com o OAuth client
   de **dev**:

   ```bash
   docker run --rm -p 127.0.0.1:8080:8080 \
     -e SPRING_DATASOURCE_URL='jdbc:postgresql://<host do branch>/finance?sslmode=require' \
     -e SPRING_DATASOURCE_USERNAME=finance_app -e SPRING_DATASOURCE_PASSWORD \
     -e GOOGLE_CLIENT_ID -e GOOGLE_CLIENT_SECRET -e APP_OWNER_EMAIL \
     ghcr.io/alanbbarros/finance:X.Y.Z
   ```

   (`-e NOME` sem valor repassa a variável do seu shell: a senha não aparece
   na linha de comando.) O Flyway aplica as migrations novas no branch.
2. Pare e suba a **imagem anterior** contra o mesmo branch. Entre, crie um
   lançamento e apague. Se der erro, a migration não é compatível com a
   versão anterior: volte ao PR (expand/contract, ADR 0026).
3. Apague o branch: `$NEONCTL branches delete ensaio-vX.Y.Z --project-id "$NEON_PROJECT_ID"`.

Se a mudança **não puder** ser compatível, a release descreve antes do deploy
como voltar (restauração do Neon, o que acontece com o que foi gravado
depois) e você aprova sabendo disso (ADR 0026).

## Rollback

Voltar a imagem **não** volta o banco. É seguro porque toda migration é
compatível com a versão anterior e foi ensaiada (seção acima). Nunca volte
para uma versão anterior ao login (Fase 3): ela exporia os dados. O smoke
falha nesse caso, mas a versão já estaria no ar.

**Opção 1, pelo Render (mais rápida, sem aprovação):** painel do serviço >
*Events* > no deploy anterior que estava bom, *Rollback*. O Render usa a
mesma imagem (pelo digest) daquele deploy. Ele guarda só alguns deploys
recentes, conforme o plano
([render.com/docs/rollbacks](https://render.com/docs/rollbacks)).

Antes da opção 2, veja em *Actions* > *deploy* se há um run parado em
*Waiting*. Só um deploy roda por vez: enquanto ele espera aprovação, o
rollback fica na fila atrás dele. *Review deployments* > **Reject** (ou
*Cancel workflow*) libera a fila.

**Opção 2, pelo GitHub (qualquer versão publicada):** *Actions* > *deploy* >
*Run workflow* na `main`:

- *tag*: a versão boa (ex.: `v0.3.1`);
- *build*: **desmarcado** (reusa a imagem do GHCR; sem build, scan nem smoke
  E2E, porque é emergência e essa imagem já passou pelo scan quando saiu; o
  smoke E2E vale para as releases depois do #81, não para a 0.3.0 e a 0.3.1);
- *deploy*: marcado.

Aprove o deploy como numa release. O smoke roda igual.

Depois do rollback, corrija para a frente: PR `fix:` > release nova > deploy.
O release-please não precisa de nada especial.

**Quando o banco também precisa voltar** (release com exceção declarada, ou
dado corrompido): o Neon Free restaura até **6 h** para trás (*Branches* >
`main` > *Restore*). Tudo o que foi gravado depois se perde; se passou da
janela, a fonte é o backup ([backup.md](backup.md)). Decida com o que a
release declarou antes do deploy.

## Repetir um deploy

Para aplicar variável nova do Environment Group sem mudar de versão (o
*Restart* do Render reaproveita a configuração antiga, ADR 0021): *Run
workflow* com a tag atual, *build* desmarcado, *deploy* marcado. Ou rode
`infra/render/setup.sh`, que já dispara um deploy.

Com a mesma versão, o passo "Esperar a versão nova no ar" espera o id da
instância em `/api/actuator/info` mudar. Há duas exceções, em que o passo
olha só a versão e passa na hora: repetir o deploy da 0.3.0, anterior a esse
id, e a instância não responder antes do hook (o job avisa). Nelas, confira em
*Render → Events* que o deploy terminou como *Live*.

## Quando o workflow falha

| Onde | Sintoma | O que fazer |
| --- | --- | --- |
| `prepare` | tag inválida ou fora da `main` | Use a tag de uma release (`vX.Y.Z`); só sai para produção o que passou pela `main` |
| `prepare` | build só a partir da tag | *Run workflow* com *Use workflow from* = a tag, não a `main` ([ci.md](ci.md#cd-workflow-deploy-githubworkflowsdeployyml)) |
| `image` / Trivy | CVE HIGH/CRITICAL com correção | *Security* > *Code scanning*, categoria `trivy-image`. Atualize a dependência num PR `fix(deps):` (gera release nova). Risco aceito: `.trivyignore` com ID, motivo e data de revisão (docs/ci.md) |
| `smoke` | teste do Playwright falhou | Artefato `playwright-report` do run (trace de cada teste). Instável? *Re-run failed jobs* (até 7 dias, mesma imagem). Para reproduzir com a mesma imagem: `git switch --detach vX.Y.Z`, artefato `image` do run, `docker load -i image.tar`, `SANDBOX_IMAGE=ghcr.io/alanbbarros/finance:X.Y.Z npm run sandbox` e `cd frontend && npx playwright test --workers=1`. Bug de verdade: a X.Y.Z fica sem imagem; corrija num PR com o rótulo `e2e`, e a correção sai na próxima release |
| `smoke` | API não respondeu ou `OOMKilled=true` nos logs | A imagem não sobe ou não cabe em 0,1 CPU / 512 MB: no Render também não subiria. Veja o passo *Logs dos containers* |
| `smoke` / `publish` | id da imagem diferente | O artefato não é a imagem do job `image`. Não publique: rode o workflow de novo e, se repetir, investigue o run (artefato trocado) |
| `publish` / push | `denied` no GHCR | Pacote > *Package settings* > *Manage Actions access*: repositório `finance` com **Write**; depois, *Re-run failed jobs* (até 7 dias) |
| `deploy` / digest | imagem não encontrada | Pacote privado (o Render também não conseguiria puxar): torne público (deploy.md, passo 3) |
| `deploy` / hook | 400 | `imgURL` com host ou repositório diferente da imagem do serviço no Render |
| `deploy` / hook | 404 | Hook regenerado no Render: atualize o secret `RENDER_DEPLOY_HOOK_URL` |
| `deploy` / hook | 409 | Serviço suspenso (cota de horas ou banda do mês, ADR 0017): painel do Render |
| `deploy` / esperar versão | 18 min sem a versão nova | O Render cancela o deploy que não passa no health check em 15 min e **mantém a versão anterior**. Painel > *Events* e *Logs*: variável faltando, erro do Flyway, falta de memória |
| `deploy` / smoke | readiness falha | Neon: cota de CU-h do mês esgotada (compute suspenso), senha trocada, região. Painel do Neon > *Monitoring* |
| `deploy` / smoke | `/api/cards` sem 401 | Versão sem login no ar: faça rollback para uma versão com login **agora** |

Nenhuma falha do workflow derruba a versão que estava no ar: até o Render
trocar o tráfego, a anterior continua atendendo.

## Go-live

Feito uma vez: levar os dados reais para o Neon e fazer o primeiro deploy.
Os dois passos dependem do **seu OK**: você roda cada comando, e o script de
migração pede para digitar o host de destino antes de copiar qualquer coisa.

### Antes de começar

- [ ] Uma release com o login (Fase 3, PR #60) e com o workflow `deploy`
      (Fase 6). Nunca publique uma versão sem login: o serviço do Render é
      público.
- [ ] A imagem dessa release publicada e **pública** no GHCR
      ([deploy.md](deploy.md), passo 3). O Trivy da imagem só deixa publicar
      com o Spring Boot atualizado (roadmap, Fase 6).
- [ ] Neon criado e **vazio** ([deploy.md](deploy.md), passo 2). O serviço
      do Render ainda **não** existe.
- [ ] OAuth client de produção: só depois do serviço (precisa da URL).

### 1. Migração dos dados reais

Por que antes do primeiro boot: as migrations inserem categorias com ids
aleatórios. Com o app já rodando no Neon, os ids não batem com os do dump
local, e o script recusa banco que não esteja vazio.

1. **Pare o app local** (feche as janelas da API e do Angular abertas pelo
   `start-dev.ps1`; se usou o compose inteiro, `docker compose stop app`). O
   Postgres local continua no ar: `docker compose up -d postgres`. Daqui em
   diante, nada mais grava no banco local.
2. **Confira as versões do schema.** A última migration do banco local não
   pode ser mais nova que a da release que vai para produção:

   ```bash
   docker exec finance-postgres psql -U finance -d finance -Atc \
     "select version from flyway_schema_history where success and version is not null order by installed_rank desc limit 1"
   git ls-tree --name-only vX.Y.Z backend/src/main/resources/db/migration/ | sort -V | tail -1
   ```

   Local igual ou mais antigo: ok (o Flyway aplica o que falta no deploy).
   Local mais novo (rodou um branch com migration que ainda não saiu): espere
   a release com essa migration.
3. **Migre** (Git Bash, na raiz do repositório):

   ```bash
   eval "$(bash infra/neon/setup.sh --env)"
   bash infra/neon/migrate-local-to-neon.sh
   ```

   O script mostra origem e destino, pede que você digite o host do Neon,
   faz o `pg_dump` dentro do container local, restaura numa transação única
   (entra tudo ou nada) e compara a contagem de linhas de cada tabela. O dump
   fica numa pasta temporária só sua e é apagado no fim, com sucesso ou erro.
4. A partir daqui, **produção é a fonte da verdade**. Não use mais o app local
   com os dados reais (as duas cópias divergiriam). Não apague o volume local
   até o backup da Fase 8 estar rodando ([backup.md](backup.md)): ele é o
   plano de volta.

### 2. Primeiro deploy

1. Serviço no Render, OAuth client de produção e environment `production`:
   [deploy.md](deploy.md), passos 5 a 7.
2. Acompanhe no painel do Render (*Events* e *Logs*): o Flyway valida o
   histórico restaurado e aplica só as migrations que faltarem; a subida leva
   de 1 a 3 min em 0,1 CPU.
3. Confira:
   - [ ] `/api/actuator/info` mostra a versão; liveness e readiness `UP`;
   - [ ] login com a sua conta Google entra; outra conta é recusada;
   - [ ] os números batem com o que você via no local (saldo do mês, fatura
         atual, dívidas);
   - [ ] criar e apagar um lançamento de teste funciona.
4. **Teste o CD de ponta a ponta:** *Actions* > *deploy* > *Run workflow* com
   a tag atual, *build* desmarcado e *deploy* marcado. Aprove. O run deve
   terminar verde (hook, espera da versão e smoke). Daqui em diante, toda
   release segue a seção [Deploy de uma release](#deploy-de-uma-release).
5. **Primeira semana:** consumo de CU-h no Neon e de horas no Render
   (*Workspace* > *Billing* > *Usage*), ADRs 0017 e 0018. Até o keep-alive da
   Fase 8 existir, o app hiberna após 15 min sem acesso e a primeira visita
   espera ele subir.

### Se der errado no go-live

- **Deploy não sobe:** a versão anterior não existe, então o Render mostra o
  erro e o serviço fica fora. *Logs* do Render; variável faltando no grupo é
  o mais comum. Corrija com `infra/render/setup.sh` (ele já faz o deploy).
- **Dados errados em produção:** volte a usar o local (o volume está
  intacto), recrie o banco do Neon (abaixo) e repita a migração. O que foi
  gravado em produção nesse meio-tempo se perde: decida rápido.

### Banco do Neon não está vazio

Acontece se o app subiu contra o Neon antes da migração. Para recomeçar,
recrie o banco vazio. **Apaga tudo o que estiver no banco `finance` do
Neon**: só faça se lá não houver nada que você queira guardar.

1. Render > serviço `finance` > *Settings* > *Suspend Web Service* (o app
   para de conectar).
2. Recrie o banco, com o mesmo dono:

   ```bash
   NEONCTL="npx -y neonctl@9.15.3"
   $NEONCTL databases delete finance --project-id "$NEON_PROJECT_ID"
   $NEONCTL databases create --name finance --owner-name finance_app --project-id "$NEON_PROJECT_ID"
   ```

3. Rode a migração (seção 1, passo 3).
4. *Resume Web Service* no Render e faça um deploy (`infra/render/setup.sh`
   ou o workflow com *build* desmarcado).

## Rotinas diárias e Healthchecks.io

O app roda três rotinas por dia (ADR [0022](adr/0022-rotinas-diarias-no-proprio-app.md)),
no horário de São Paulo e também na subida (recuperação, se o container
estava fora do ar no horário). Cada uma, ao terminar, avisa o seu check no
Healthchecks.io (ADR [0023](adr/0023-observabilidade-e-keep-alive.md)); se o
aviso não chega no prazo, você recebe um e-mail.

| Check | Rotina | Horário | O que faz |
| --- | --- | --- | --- |
| `finance-recorrencias` | `RecurringMaterializationService` | 00:05 | Gera os lançamentos previstos das recorrências (hoje até +90 dias) |
| `finance-consignado` | `PayrollDebtService` | 00:10 | Dá baixa nas parcelas vencidas do consignado |
| `finance-sessoes` | `SessionCleanupJob` | 00:20 | Apaga as sessões de login expiradas |

Como funciona:

- Sucesso: `POST https://hc-ping.com/<ping key>/<check>?create=1`, só depois
  do commit da rotina. O `create=1` cria o check no primeiro aviso, com
  *Period* 1 dia e *Grace* 1 hora (o padrão serve).
- Falha: o mesmo endereço com `/fail`, e o corpo traz só o tipo da exceção.
  A rotina falha como antes; o aviso nunca a derruba nem a trava (timeout de
  5 s, erro do aviso vira só log `Healthchecks.io: aviso ...`).
- `HEALTHCHECKS_PING_KEY` vazia desliga os avisos (dev, sandbox, testes). Na
  subida o log diz `Healthchecks.io desligado`.
- Reinício e deploy também mandam aviso (a recuperação roda na subida): aviso
  fora da meia-noite é normal.

### Ligar (uma vez)

1. Conta no <https://healthchecks.io> (plano Hobbyist, sem cartão: ADR 0016).
   O projeto padrão serve; o e-mail da conta já vem como integração.
2. *Settings* do projeto > seção **Ping key**: gere a chave e copie. Ela é
   segredo (vai na URL de todo aviso). Não confunda com as *API keys*, que
   o app não usa.
3. Render > *Environment Groups* > `finance-prod`: variável
   `HEALTHCHECKS_PING_KEY` com a chave ([deploy.md](deploy.md), passo 5).
4. Faça um **deploy** (o *Restart* reaproveita a configuração antiga, ADR
   0021). Na subida, os três checks aparecem verdes no painel.

Antes do keep-alive (UptimeRobot) o Render Free hiberna o app após 15 min sem
acesso: a rotina da meia-noite não roda e só roda quando alguém abre o app.
Até lá, espere alertas nos dias sem acesso.

### Chegou o e-mail de alerta

O e-mail diz qual check está **down**. No painel do Healthchecks.io, o
histórico do check mostra se chegou um `/fail` ou se o aviso simplesmente
não veio.

| Sintoma | Causa provável | O que fazer |
| --- | --- | --- |
| Chegou `/fail` | A rotina deu exceção (o corpo do aviso traz o tipo) | Sentry e *Logs* do Render na hora do aviso. Corrigida a causa, um deploy ou *Restart* roda a rotina de novo na subida; ou espere a próxima madrugada |
| Aviso não veio, app fora do ar | Serviço suspenso (cota do mês) ou hibernando | *Events* do Render. Hibernando: abrir o app roda a recuperação; confira o UptimeRobot |
| Aviso não veio, app no ar | O aviso não saiu ou a rotina não rodou | *Logs* do Render: `Healthchecks.io: aviso ... não saiu` = rede; `recusado (HTTP ...)` = chave errada (404) ou excesso de avisos (429); `Healthchecks.io desligado` = variável faltando no deploy. Sem log nenhum da rotina: faça um *Restart* (roda a recuperação) e abra um issue |

Atrasar alguns dias não perde dado: a baixa do consignado pega todas as
parcelas vencidas, e as recorrências geram até 90 dias à frente (ADR 0022). A limpeza de sessões só evita que a tabela
cresça. Quando a rotina volta a avisar, o check fica verde e chega um e-mail
**up**.

Trocar a ping key (vazou): *Settings* do projeto no Healthchecks.io > revogue
e gere outra, atualize `HEALTHCHECKS_PING_KEY` no Render e faça deploy. Os
checks continuam os mesmos (o slug não muda).
