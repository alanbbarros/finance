#!/usr/bin/env bash
# Teste de restauração de um backup (ADR 0024): backup que nunca foi
# restaurado não conta como backup. Repetir a cada trimestre (docs/backup.md).
#
# Descriptografa o arquivo baixado do B2, restaura num Postgres 17 descartável
# (container sem porta publicada, apagado no fim) e mostra só contagens: nenhum
# dado financeiro aparece na tela.
#
# Uso: infra/backup/restore-test.sh <arquivo.dump.age> <chave-privada-age>
#   A chave privada fica no gerenciador de senhas; salve-a num arquivo
#   temporário fora do repositório e apague depois.
# Requer: docker, age.
set -euo pipefail

if [[ $# -ne 2 ]]; then
  echo "Uso: $0 <arquivo.dump.age> <chave-privada-age>" >&2
  exit 2
fi
backup="$1"
identity="$2"
for cmd in docker age; do
  command -v "$cmd" > /dev/null || { echo "Falta o comando: $cmd" >&2; exit 2; }
done
[[ -f "$backup" ]] || { echo "Arquivo não encontrado: $backup" >&2; exit 2; }
[[ -f "$identity" ]] || { echo "Chave não encontrada: $identity" >&2; exit 2; }

container="finance-restore-test-$$"
workdir="$(mktemp -d)"
cleanup() {
  # -v: apaga também o volume anônimo do Postgres, onde ficou a cópia
  # restaurada (descriptografada) dos dados de produção.
  docker rm -f -v "$container" > /dev/null 2>&1 || true
  rm -rf "$workdir"
}
trap cleanup EXIT

echo "1/4 Descriptografando..."
age --decrypt --identity "$identity" --output "$workdir/finance.dump" "$backup"

echo "2/4 Subindo Postgres 17 descartável..."
docker run -d --name "$container" \
  -e POSTGRES_PASSWORD=restore-test -e POSTGRES_DB=finance \
  postgres:17-alpine > /dev/null
# -h 127.0.0.1: durante a inicialização a imagem sobe um servidor temporário
# só no socket e depois reinicia; pelo TCP, "pronto" é o servidor definitivo.
for _ in $(seq 1 60); do
  docker exec "$container" pg_isready -h 127.0.0.1 -U postgres -d finance > /dev/null 2>&1 && break
  sleep 1
done
docker exec "$container" pg_isready -h 127.0.0.1 -U postgres -d finance > /dev/null

echo "3/4 Restaurando..."
# Envie o dump pela entrada padrão para funcionar também no Git Bash,
# que converte caminhos Linux passados ao executável do Docker no Windows.
docker exec -i "$container" pg_restore --exit-on-error --no-owner --no-privileges \
  -U postgres -d finance < "$workdir/finance.dump"

echo "4/4 Conferindo (só contagens)..."
docker exec "$container" psql -U postgres -d finance -v ON_ERROR_STOP=1 -At -c \
  "SELECT 'última migration: V' || version FROM flyway_schema_history
   WHERE success ORDER BY installed_rank DESC LIMIT 1;"
# Contagem estimada pelas estatísticas, que o ANALYZE atualiza.
docker exec "$container" psql -U postgres -d finance -v ON_ERROR_STOP=1 -c "ANALYZE;" > /dev/null
docker exec "$container" psql -U postgres -d finance -v ON_ERROR_STOP=1 -c "
  SELECT relname AS tabela, n_live_tup AS linhas
  FROM pg_stat_user_tables ORDER BY relname;"

echo "Restauração OK. Anote a data e o resultado em docs/backup.md."
