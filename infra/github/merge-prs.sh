#!/usr/bin/env bash
# Mergeia uma fila de PRs na main, um de cada vez, sem você ficar clicando.
#
# Por que um de cada vez: a main exige branch atualizada (checks "strict"). Cada
# merge deixa os outros PRs para trás; cada um precisa ser atualizado e passar no
# CI de novo antes de entrar. O merge queue do GitHub faria isso, mas só existe
# em repositório de organização.
#
# Para cada PR, na ordem:
#   1. espera a base virar "main" (PR empilhado é redirecionado sozinho quando a
#      base entra, porque o repo apaga a branch depois do merge);
#   2. atualiza a branch (Dependabot: comenta "@dependabot rebase");
#   3. agenda o merge por squash com --auto: só acontece com os checks
#      obrigatórios verdes;
#   4. espera o merge. Check obrigatório vermelho, conflito ou PR fechado: para
#      e diz qual foi. Rodar de novo continua de onde parou (pula os já mergeados).
#
# Uso (Git Bash, na raiz do repo):
#   bash infra/github/merge-prs.sh 77 78 79   # os PRs, na ordem do merge
set -euo pipefail

REPO="${REPO:-alanbbarros/finance}"
# O PR de release do release-please fica de fora: ele entra depois, de
# propósito, quando você decide publicar uma versão.
[ "$#" -gt 0 ] || { echo "uso: bash infra/github/merge-prs.sh <pr> [<pr>...]" >&2; exit 2; }
QUEUE=("$@")
POLL=30            # segundos entre consultas
TIMEOUT=$((45 * 60)) # por PR: atualizar + CI + merge

log() { printf '[%s] %s\n' "$(date +%H:%M:%S)" "$*" >&2; }
die() { log "PAROU: $*"; exit 1; }
field() { gh pr view "$1" --repo "$REPO" --json "$2" --jq ".$2"; }

command -v gh >/dev/null || die "gh não encontrado."
gh auth status >/dev/null 2>&1 || die "rode 'gh auth login' antes."

if [ "$(gh api "repos/$REPO" --jq .allow_auto_merge)" != true ]; then
  log "O auto-merge está desligado no repositório. Ele só agenda o merge para"
  log "quando os checks obrigatórios passarem; não pula nenhuma regra da main."
  read -rp "Ligar agora (gh repo edit --enable-auto-merge)? [s/N] " ok </dev/tty
  [ "$ok" = s ] || die "auto-merge desligado."
  gh repo edit "$REPO" --enable-auto-merge
fi

log "Fila: ${QUEUE[*]}"
for pr in "${QUEUE[@]}"; do
  state=$(field "$pr" state)
  if [ "$state" = MERGED ]; then log "#$pr já mergeado, pulando."; continue; fi
  [ "$state" = OPEN ] || die "#$pr está $state."
  title=$(field "$pr" title)
  log "==> #$pr $title"
  deadline=$((SECONDS + TIMEOUT))

  # 1. Base = main (empilhado: o GitHub redireciona segundos depois do merge da base).
  until [ "$(field "$pr" baseRefName)" = main ]; do
    [ "$SECONDS" -lt "$deadline" ] || die "#$pr ainda não aponta para a main (base: $(field "$pr" baseRefName))."
    log "    esperando a base de #$pr virar main..."
    sleep "$POLL"
  done

  # 2. Atualizar a branch, se estiver para trás.
  until merge_state=$(field "$pr" mergeStateStatus) && [ "$merge_state" != UNKNOWN ]; do sleep 5; done
  if [ "$merge_state" = DIRTY ]; then
    die "#$pr tem conflito com a main: resolva (ou peça para mim) e rode de novo."
  fi
  if [ "$merge_state" = BEHIND ]; then
    if gh pr view "$pr" --repo "$REPO" --json author --jq .author.login | grep -q dependabot; then
      head=$(field "$pr" headRefOid)
      log "    Dependabot: pedindo rebase"
      gh pr comment "$pr" --repo "$REPO" --body "@dependabot rebase" >/dev/null
      until [ "$(field "$pr" headRefOid)" != "$head" ]; do
        [ "$SECONDS" -lt "$deadline" ] || die "o Dependabot não fez o rebase de #$pr."
        sleep "$POLL"
      done
    else
      log "    atualizando a branch com a main"
      gh pr update-branch "$pr" --repo "$REPO" >/dev/null \
        || die "não consegui atualizar #$pr (conflito?)."
    fi
  fi

  # A main exige todas as conversas resolvidas: com alguma aberta o merge nunca
  # acontece, então para já em vez de esperar o tempo-limite.
  open_threads=$(gh api graphql -F n="$pr" -f o="${REPO%%/*}" -f r="${REPO##*/}" -f query='
    query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){pullRequest(number:$n){
      reviewThreads(first:100){nodes{isResolved}}}}}' \
    --jq '[.data.repository.pullRequest.reviewThreads.nodes[] | select(.isResolved | not)] | length')
  [ "$open_threads" = 0 ] \
    || die "#$pr tem $open_threads conversa(s) aberta(s): resolva no PR e rode de novo."

  # 3. Agendar o merge. Título explícito: com squash ele vira o commit na main,
  #    que o release-please lê para decidir a versão.
  gh pr merge "$pr" --repo "$REPO" --squash --auto --subject "$title (#$pr)" >/dev/null \
    || die "o GitHub recusou agendar o merge de #$pr."
  log "    merge agendado; esperando o CI"

  # 4. Esperar o merge (ou um check obrigatório falhar).
  while [ "$(field "$pr" state)" != MERGED ]; do
    [ "$SECONDS" -lt "$deadline" ] || die "#$pr não entrou em $((TIMEOUT / 60)) min."
    [ "$(field "$pr" state)" = OPEN ] || die "#$pr foi fechado sem merge."
    failed=$(gh pr checks "$pr" --repo "$REPO" --required --json name,bucket \
      --jq '[.[] | select(.bucket == "fail") | .name] | join(", ")' 2>/dev/null || true)
    [ -z "$failed" ] || die "#$pr: check obrigatório falhou ($failed). Veja: gh pr checks $pr"
    sleep "$POLL"
  done
  log "    #$pr mergeado."
done

log "Fila concluída. O release-please abre (ou atualiza) o PR da próxima versão."
