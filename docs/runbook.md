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
       image    build linux/amd64 -> Trivy da imagem -> push no GHCR
                (tags X.Y.Z e sha-<commit>)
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

**Opção 2, pelo GitHub (qualquer versão publicada):** *Actions* > *deploy* >
*Run workflow* na `main`:

- *tag*: a versão boa (ex.: `v0.3.1`);
- *build*: **desmarcado** (reusa a imagem do GHCR; sem build nem scan, porque
  é emergência e essa imagem já passou pelo scan quando saiu);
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

Atenção: com a mesma versão, o passo "Esperar a versão nova no ar" passa na
hora, porque a versão antiga já responde com esse número. Confira em
*Render → Events* que o deploy terminou como *Live* antes de dar por feito.

## Quando o workflow falha

| Onde | Sintoma | O que fazer |
| --- | --- | --- |
| `prepare` | tag inválida ou fora da `main` | Use a tag de uma release (`vX.Y.Z`); só sai para produção o que passou pela `main` |
| `image` / Trivy | CVE HIGH/CRITICAL com correção | *Security* > *Code scanning*, categoria `trivy-image`. Atualize a dependência num PR `fix(deps):` (gera release nova). Risco aceito: `.trivyignore` com ID, motivo e data de revisão (docs/ci.md) |
| `image` / push | `denied` no GHCR | Pacote > *Package settings* > *Manage Actions access*: repositório `finance` com **Write** |
| `deploy` / digest | imagem não encontrada | Pacote privado (o Render também não conseguiria puxar): torne público (deploy.md, passo 3) |
| `deploy` / hook | 400 | `imgURL` com host ou repositório diferente da imagem do serviço no Render |
| `deploy` / hook | 404 | Hook regenerado no Render: atualize o secret `RENDER_DEPLOY_HOOK_URL` |
| `deploy` / hook | 409 | Serviço suspenso (cota de horas ou banda do mês, ADR 0017): painel do Render |
| `deploy` / esperar versão | 18 min sem a versão nova | O Render cancela o deploy que não passa no health check em 15 min e **mantém a versão anterior**. Painel > *Events* e *Logs*: variável faltando, erro do Flyway, falta de memória |
| `deploy` / smoke | readiness falha | Neon: cota de CU-h do mês esgotada (compute suspenso), senha trocada, região. Painel do Neon > *Monitoring* |
| `deploy` / smoke | `/api/cards` sem 401 | Versão sem login no ar: faça rollback para uma versão com login **agora** |

Nenhuma falha do workflow derruba a versão que estava no ar: até o Render
trocar o tráfego, a anterior continua atendendo.
