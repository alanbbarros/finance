#!/usr/bin/env bash
# Cria (ou reencontra) o projeto Neon de produção do Finance (ADR 0018).
# Idempotente: se o projeto já existe, não cria nada e só mostra os dados.
#
#   bash infra/neon/setup.sh              # cria/confere e mostra URL e usuário
#   bash infra/neon/setup.sh --env        # imprime "export ..." para o Render
#   DRY_RUN=1 bash infra/neon/setup.sh    # só mostra o que faria
#
# Uso típico (a senha vai do Neon direto para o script do Render, sem passar
# pela tela nem pela área de transferência; ver docs/deploy.md):
#
#   eval "$(bash infra/neon/setup.sh --env)"
#   bash infra/render/setup.sh
#
# Requer: Node (para o npx), jq e login no Neon: `npx neonctl auth` (abre o
# navegador) ou NEON_API_KEY exportada. Nenhum segredo fica neste arquivo.
set -euo pipefail

PROJECT_NAME="${NEON_PROJECT_NAME:-finance}"
# Mesma região do Render (Virgínia, ADR 0017): app e banco lado a lado.
REGION="${NEON_REGION:-aws-us-east-1}"
# Mesma versão do Postgres local (docker-compose.yml): o dump da migração
# (infra/neon/migrate-local-to-neon.sh) restaura sem conversão.
PG_VERSION="${NEON_PG_VERSION:-17}"
DATABASE="finance"
# Dono do banco e das tabelas: é o role que o app usa e que roda o Flyway.
ROLE="finance_app"
# Compute fixo no mínimo: 100 CU-h/mês no Free = 400 h a 0,25 CU. Autoscaling
# até 2 CU queimaria a cota 8x mais rápido num pico (ADR 0018).
CU="${NEON_CU:-0.25}"
NEONCTL="${NEONCTL:-npx -y neonctl@9.15.3}"

mode="show"
case "${1:-}" in
  --env) mode="env" ;;
  "") ;;
  *) echo "uso: setup.sh [--env]" >&2; exit 2 ;;
esac

# Mensagens vão para o stderr: no modo --env, o stdout é só o que o eval lê.
log() { printf '%s\n' "$*" >&2; }

command -v jq >/dev/null || { log "ERRO: instale o jq (winget install jqlang.jq)."; exit 1; }
# O jq do Windows (winget) termina as linhas com \r\n; no Git Bash o \r
# grudaria nos ids e quebraria as chamadas seguintes. Todo jq passa por aqui.
jq() { command jq "$@" | tr -d '\r'; }

org_args=()
[ -n "${NEON_ORG_ID:-}" ] && org_args=(--org-id "$NEON_ORG_ID")

neon() { $NEONCTL "$@" --output json; }

if [ "${DRY_RUN:-0}" = "1" ]; then
  log "[dry-run] procuraria o projeto '$PROJECT_NAME'; se não existir:"
  log "[dry-run] neonctl projects create --name $PROJECT_NAME --region-id $REGION" \
    "--pg-version $PG_VERSION --database $DATABASE --role $ROLE --cu $CU ${org_args[*]}"
  log "[dry-run] depois: neonctl connection-string --project-id <id>" \
    "--role-name $ROLE --database-name $DATABASE (conexão direta, sem pooler)"
  exit 0
fi

log "==> Procurando o projeto '$PROJECT_NAME'"
# Busca recursiva: funciona com a lista na raiz ou dentro de "projects".
project_id=$(neon projects list "${org_args[@]}" \
  | jq -r --arg n "$PROJECT_NAME" \
    '[.. | objects | select(has("region_id") and .name == $n)] | first | .id // empty')

if [ -z "$project_id" ]; then
  log "==> Criando o projeto em $REGION (Postgres $PG_VERSION, compute $CU CU)"
  project_id=$(neon projects create --name "$PROJECT_NAME" --region-id "$REGION" \
    --pg-version "$PG_VERSION" --database "$DATABASE" --role "$ROLE" --cu "$CU" \
    "${org_args[@]}" | jq -r '.project.id')
  log "    criado: $project_id"
else
  log "    já existe: $project_id (nada criado)"
fi

project=$(neon projects get "$project_id")
region=$(jq -r '.region_id // .project.region_id' <<<"$project")
pg=$(jq -r '.pg_version // .project.pg_version' <<<"$project")
if [ "$region" != "$REGION" ]; then
  log "AVISO: o projeto está em $region, não em $REGION. Cada consulta pagaria a"
  log "       distância até o Render (ADR 0018). Região não muda depois: recrie."
fi
[ "$pg" != "$PG_VERSION" ] && log "AVISO: Postgres $pg no Neon, $PG_VERSION no local."

# Conexão direta (sem -pooler): o pooler do Neon (PgBouncer em modo
# transação) não guarda estado de sessão, e o Flyway usa lock de sessão.
uri=$($NEONCTL connection-string --project-id "$project_id" \
  --role-name "$ROLE" --database-name "$DATABASE" --ssl require)

# postgresql://usuario:senha@host/banco?params -> partes
rest="${uri#*://}"
creds="${rest%%@*}"
hostpath="${rest#*@}"
host="${hostpath%%/*}"
user="${creds%%:*}"
password="${creds#*:}"
jdbc_url="jdbc:postgresql://${host}/${DATABASE}?sslmode=require"

if [ "$mode" = "env" ]; then
  printf 'export SPRING_DATASOURCE_URL=%q\n' "$jdbc_url"
  printf 'export SPRING_DATASOURCE_USERNAME=%q\n' "$user"
  printf 'export SPRING_DATASOURCE_PASSWORD=%q\n' "$password"
  printf 'export NEON_PROJECT_ID=%q\n' "$project_id"
  log "==> Linhas export geradas para o eval (a senha não foi exibida)."
else
  log ""
  log "Projeto:  $project_id ($region, Postgres $pg)"
  log "JDBC URL: $jdbc_url"
  log "Usuário:  $user"
  log "Senha:    não exibida. Use --env para passá-la ao infra/render/setup.sh."
  log "Painel:   https://console.neon.tech/app/projects/$project_id"
fi
