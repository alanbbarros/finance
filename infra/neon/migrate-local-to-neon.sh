#!/usr/bin/env bash
# Leva os dados REAIS do Postgres local (docker compose) para o banco de
# produção no Neon, uma vez, no go-live (docs/runbook.md#go-live).
#
#   eval "$(bash infra/neon/setup.sh --env)"   # destino: URL, usuário, senha
#   bash infra/neon/migrate-local-to-neon.sh
#
# Segurança:
#   - Só roda de forma interativa: mostra origem e destino e exige que você
#     DIGITE o host do Neon para continuar. Não há flag para pular.
#   - Recusa se o banco de destino já tiver qualquer tabela (nunca mistura
#     nem sobrescreve dados).
#   - O dump fica numa pasta temporária fora do repositório, só sua, e é
#     apagado no fim, com sucesso ou erro. Nada é impresso além de nomes de
#     tabelas e contagens de linhas.
#   - A senha do Neon vai por variável de ambiente para o container do
#     psql/pg_restore, nunca na linha de comando.
#
# Origem: o container do compose (padrão finance-postgres, banco e usuário do
# .env; exporte POSTGRES_DB/POSTGRES_USER se mudou os padrões). O pg_dump roda
# dentro dele, na mesma versão do servidor. O restore usa a imagem
# postgres:17-alpine (mesma versão do Neon, infra/neon/setup.sh).
set -euo pipefail

SOURCE_CONTAINER="${SOURCE_CONTAINER:-${CONTAINER_PREFIX:-finance}-postgres}"
SOURCE_DB="${POSTGRES_DB:-finance}"
SOURCE_USER="${POSTGRES_USER:-finance}"
PG_IMAGE="${PG_IMAGE:-postgres:17-alpine}"
export PGSSLMODE="${PGSSLMODE:-require}" # o Neon exige TLS (ADR 0018)

log() { printf '%s\n' "$*" >&2; }
die() { log "ERRO: $*"; exit 1; }

# --- Destino -----------------------------------------------------------------
: "${SPRING_DATASOURCE_URL:?rode antes: eval \"\$(bash infra/neon/setup.sh --env)\"}"
: "${SPRING_DATASOURCE_USERNAME:?rode antes: eval \"\$(bash infra/neon/setup.sh --env)\"}"
: "${SPRING_DATASOURCE_PASSWORD:?rode antes: eval \"\$(bash infra/neon/setup.sh --env)\"}"
[[ "$SPRING_DATASOURCE_URL" =~ ^jdbc:postgresql://([^/:?]+)(:([0-9]+))?/([^?]+) ]] \
  || die "SPRING_DATASOURCE_URL não é jdbc:postgresql://host[:porta]/banco."
DST_HOST="${BASH_REMATCH[1]}"
DST_PORT="${BASH_REMATCH[3]:-5432}"
DST_DB="${BASH_REMATCH[4]}"
DST_USER="$SPRING_DATASOURCE_USERNAME"
export PGPASSWORD="$SPRING_DATASOURCE_PASSWORD"

command -v docker >/dev/null || die "Docker não encontrado."
docker info >/dev/null 2>&1 || die "o Docker não está rodando (abra o Docker Desktop)."
[ "$(docker inspect -f '{{.State.Running}}' "$SOURCE_CONTAINER" 2>/dev/null)" = true ] \
  || die "o container $SOURCE_CONTAINER não está rodando (docker compose up -d postgres)."

src_psql() {
  docker exec "$SOURCE_CONTAINER" psql -X -q -At -v ON_ERROR_STOP=1 \
    -U "$SOURCE_USER" -d "$SOURCE_DB" "$@"
}
dst_psql() {
  docker run --rm -e PGPASSWORD -e PGSSLMODE "$PG_IMAGE" psql -X -q -At \
    -v ON_ERROR_STOP=1 -h "$DST_HOST" -p "$DST_PORT" -U "$DST_USER" -d "$DST_DB" "$@"
}

TABLES_SQL="select count(*) from information_schema.tables
  where table_schema = 'public' and table_type = 'BASE TABLE'"
# Gera "select 'tabela', count(*) from tabela union all ..." e executa:
# contagem exata por tabela, sem ler conteúdo.
COUNTS_SQL="select coalesce(string_agg(format('select %L, count(*) from public.%I', table_name, table_name),
  ' union all ' order by table_name), 'select null, null where false')
  from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'
  and table_name not like 'spring\_session%'"
counts() { # src_psql | dst_psql
  local query
  query=$("$1" -c "$COUNTS_SQL")
  "$1" -F ' ' -c "$query order by 1"
}

log "==> Conferindo a origem ($SOURCE_CONTAINER, banco $SOURCE_DB)"
src_tables=$(src_psql -c "$TABLES_SQL")
[ "$src_tables" -gt 0 ] || die "a origem não tem tabelas."
src_flyway=$(src_psql -c "select version from flyway_schema_history
  where success and version is not null order by installed_rank desc limit 1" 2>/dev/null || true)

log "==> Conferindo o destino ($DST_HOST, banco $DST_DB)"
dst_tables=$(dst_psql -c "$TABLES_SQL") || die "não consegui conectar no destino."
if [ "$dst_tables" != 0 ]; then
  log "ERRO: o banco de destino já tem $dst_tables tabela(s)."
  log "      O app já subiu contra ele, ou a migração já foi feita. Para recomeçar,"
  log "      recrie o banco vazio (docs/runbook.md#go-live, 'Banco do Neon não está vazio')."
  exit 1
fi

cat >&2 <<EOF

  ORIGEM   container $SOURCE_CONTAINER, banco $SOURCE_DB
           $src_tables tabelas, migration Flyway mais recente: V${src_flyway:-?}
  DESTINO  $DST_HOST:$DST_PORT, banco $DST_DB, usuário $DST_USER (vazio)

  Antes de seguir:
  - o app local está PARADO (nada mais grava no banco local depois do dump);
  - a release em produção tem migrations até V${src_flyway:-?} ou mais novas
    (uma origem mais nova que a release não sobe; ver o runbook);
  - o serviço do Render ainda não subiu contra este banco.

EOF
if ! { exec 3</dev/tty; } 2>/dev/null; then
  die "precisa de um terminal interativo para a confirmação."
fi
read -r -u 3 -p "Para copiar os dados, digite o host de destino ($DST_HOST): " typed
exec 3<&-
[ "$typed" = "$DST_HOST" ] || die "confirmação não confere; nada foi feito."

workdir=$(mktemp -d)
chmod 700 "$workdir"
trap 'rm -rf "$workdir"' EXIT
dump="$workdir/finance.dump"

log "==> pg_dump da origem (formato custom, sem dono nem grants)"
# Sem dono e sem grants: no Neon tudo passa a pertencer ao role do app
# (finance_app), que é quem roda o Flyway. Sessões de login locais não vão:
# só a estrutura das tabelas do Spring Session (as contagens as ignoram).
docker exec "$SOURCE_CONTAINER" pg_dump -U "$SOURCE_USER" -d "$SOURCE_DB" \
  --format=custom --no-owner --no-privileges \
  --exclude-table-data='spring_session*' >"$dump"
log "    $(du -h "$dump" | cut -f1) no dump"

log "==> pg_restore no Neon (transação única: ou entra tudo, ou nada)"
docker run --rm -i -e PGPASSWORD -e PGSSLMODE "$PG_IMAGE" pg_restore \
  --no-owner --no-privileges --exit-on-error --single-transaction \
  -h "$DST_HOST" -p "$DST_PORT" -U "$DST_USER" -d "$DST_DB" <"$dump"

log "==> Comparando as contagens de linhas por tabela"
src_counts=$(counts src_psql)
dst_counts=$(counts dst_psql)
if [ "$src_counts" = "$dst_counts" ]; then
  sed 's/ / = /; s/^/    /' <<<"$src_counts" >&2
  log "    todas as tabelas conferem."
else
  log "ERRO: as contagens divergem (origem | destino):"
  diff <(echo "$src_counts") <(echo "$dst_counts") >&2 || true
  exit 1
fi

log ""
log "Pronto. O dump temporário foi apagado. Próximo passo: o deploy no Render"
log "(docs/runbook.md#go-live). Não apague o volume local ainda: ele é o"
log "plano de volta até o backup da Fase 8 estar rodando."
