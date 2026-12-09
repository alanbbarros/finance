#!/bin/sh
# Procura segredos no conteúdo em stage e BLOQUEIA o commit se achar (ADR 0027).
#
# Copia os arquivos do índice (não os da pasta de trabalho) para uma pasta
# temporária e roda `gitleaks dir` nela. Não depende do .git, então funciona
# também em `git worktree`, onde o .git é um arquivo que aponta para fora.
#
# Usa o gitleaks local se existir; senão, a imagem oficial no Docker, fixada
# por versão e digest (atualizar junto com o gitleaks do CI). Falha fechado:
# sem nenhum dos dois, ou com erro do próprio gitleaks, o commit não passa.
#
# Pular é um ato deliberado:
#   LEFTHOOK_EXCLUDE=gitleaks git commit ...   só este job
#   LEFTHOOK=0 git commit ...                  todos os hooks
set -eu

IMAGE=ghcr.io/gitleaks/gitleaks:v8.30.1@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f
ARGS="dir --redact --verbose --no-banner --exit-code 1 ."
SKIP_HINT="Para pular só esta checagem, de propósito: LEFTHOOK_EXCLUDE=gitleaks git commit ..."

fail() {
  printf 'gitleaks: %s\n' "$@" >&2
  exit 1
}

tmp=$(mktemp -d) || fail "não consegui criar a pasta temporária."
trap 'rm -rf "$tmp"' EXIT
scan="$tmp/scan"
mkdir "$scan"

# Adicionados, copiados, modificados ou renomeados; mais a configuração do
# gitleaks, se o repositório tiver uma (ela vale a partir da pasta varrida).
git diff --cached --name-only -z --diff-filter=ACMR >"$tmp/files"
[ -s "$tmp/files" ] || exit 0
git ls-files -z -- .gitleaks.toml .gitleaksignore >>"$tmp/files"

# git é um executável do Windows no Git Bash: o prefixo vai em formato nativo.
prefix=$(cd "$scan" && (pwd -W 2>/dev/null || pwd))
git checkout-index -f -z --stdin --prefix="$prefix/" <"$tmp/files" ||
  fail "não consegui copiar os arquivos em stage."

if command -v gitleaks >/dev/null 2>&1; then
  # shellcheck disable=SC2086
  (cd "$scan" && gitleaks $ARGS) ||
    fail "segredo encontrado ou erro do gitleaks (veja acima); commit bloqueado." "$SKIP_HINT"
  exit 0
fi

if docker info >/dev/null 2>&1; then
  # Os arquivos entram por stdin (tar), não por volume: nenhum caminho do
  # Windows precisa ser traduzido, e uma montagem vazia não vira "nada achado".
  tar -C "$scan" -cf "$tmp/scan.tar" . || fail "não consegui empacotar os arquivos em stage."
  MSYS_NO_PATHCONV=1 docker run --rm -i --entrypoint sh "$IMAGE" -c \
    "mkdir /tmp/scan && tar -xf - -C /tmp/scan && cd /tmp/scan && [ -n \"\$(ls -A)\" ] && gitleaks $ARGS" \
    <"$tmp/scan.tar" ||
    fail "segredo encontrado ou erro do gitleaks/Docker (veja acima); commit bloqueado." "$SKIP_HINT"
  exit 0
fi

fail "nem o gitleaks nem o Docker estão disponíveis; commit bloqueado." \
  "Abra o Docker Desktop (ou instale o gitleaks: https://github.com/gitleaks/gitleaks) e tente de novo." \
  "$SKIP_HINT"
