#!/bin/sh
# Procura segredos nas mudanças em stage. Usa o gitleaks local se existir;
# senão, a imagem oficial no Docker. Sem nenhum dos dois, avisa e segue
# (o CI roda a mesma checagem e bloqueia o PR).
set -e
if command -v gitleaks >/dev/null 2>&1; then
  exec gitleaks git --pre-commit --staged --redact --no-banner .
fi
if docker info >/dev/null 2>&1; then
  repo_path=$(pwd -W 2>/dev/null || pwd)
  MSYS_NO_PATHCONV=1 exec docker run --rm -v "$repo_path:/repo" -w /repo \
    ghcr.io/gitleaks/gitleaks:latest git --pre-commit --staged --redact --no-banner /repo
fi
echo "gitleaks: nem binário nem Docker disponíveis; checagem pulada (o CI vai checar)." >&2
