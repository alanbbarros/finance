#!/usr/bin/env bash
# Configura um repositório GitHub com as práticas do projeto.
# Idempotente: pode rodar de novo a qualquer momento (atualiza em vez de duplicar).
#
#   bash infra/github/setup-repo.sh alanbbarros/finance
#   REQUIRED_CHECKS="backend,frontend" bash infra/github/setup-repo.sh alanbbarros/finance
#   REQUIRED_CHECKS="" bash infra/github/setup-repo.sh ...   # nenhum check obrigatório
#
# Requer: gh autenticado com permissão de admin no repositório.
set -euo pipefail

REPO="${1:?uso: setup-repo.sh <dono/repo>}"
# Checks de CI que precisam passar para o merge: o "name:" de cada job em
# .github/workflows (ver docs/ci.md). Um nome que nenhum workflow produz trava
# todos os merges em "Expected"; renomeou o job, atualize aqui e rode de novo.
# Trivy fica de fora até a main estar sem achados (docs/ci.md).
DEFAULT_CHECKS="backend,frontend,gitleaks,commitlint"
DEFAULT_CHECKS+=",codeql (java-kotlin),codeql (javascript-typescript),codeql (actions)"
REQUIRED_CHECKS="${REQUIRED_CHECKS-$DEFAULT_CHECKS}"
# Só aceita o check se vier do GitHub Actions (id do app 15368). Sem isso,
# qualquer integração com acesso ao repo poderia reportar "backend: success".
ACTIONS_APP_ID=15368

# Trava de segurança: exigir um check que nenhum workflow da main produz
# prende todos os PRs. Antes de mexer em qualquer coisa, confere que os
# workflows estão na branch padrão e que o release-please usa o token do App
# (com o GITHUB_TOKEN o PR de release não dispara o CI e ficaria preso).
# FORCE=1 pula a conferência.
workflow_file() {
  gh api "repos/$REPO/contents/.github/workflows/$1" --jq .content 2>/dev/null | base64 -d 2>/dev/null || true
}
if [ -n "$REQUIRED_CHECKS" ] && [ "${FORCE:-0}" != "1" ]; then
  for wf in ci.yml commitlint.yml codeql.yml; do
    if [ -z "$(workflow_file "$wf")" ]; then
      echo "ERRO: .github/workflows/$wf não está na branch padrão; os checks dele nunca apareceriam." >&2
      echo "      Faça o merge dos PRs da Fase 4 antes (ou FORCE=1)." >&2
      exit 1
    fi
  done
  if ! grep -q create-github-app-token <<<"$(workflow_file release-please.yml)"; then
    echo "ERRO: o release-please ainda usa o GITHUB_TOKEN; o PR de release ficaria sem checks." >&2
    echo "      Crie o GitHub App e faça o merge do PR que troca o token antes (ou FORCE=1)." >&2
    exit 1
  fi
fi

echo "==> Merge: só squash, título do PR vira a mensagem; apaga a branch após o merge"
gh api -X PATCH "repos/$REPO" --silent \
  -F allow_squash_merge=true -F allow_merge_commit=false -F allow_rebase_merge=false \
  -f squash_merge_commit_title=PR_TITLE -f squash_merge_commit_message=COMMIT_MESSAGES \
  -F delete_branch_on_merge=true -F allow_update_branch=true -F allow_auto_merge=false \
  -F has_wiki=false -F has_projects=false

echo "==> Actions: token só-leitura por padrão; workflows podem abrir PR (release-please)"
gh api -X PUT "repos/$REPO/actions/permissions/workflow" --silent \
  -f default_workflow_permissions=read -F can_approve_pull_request_reviews=true

echo "==> Segurança: alertas e correções do Dependabot, secret scanning com push protection"
gh api -X PUT "repos/$REPO/vulnerability-alerts" --silent
gh api -X PUT "repos/$REPO/automated-security-fixes" --silent
gh api -X PUT "repos/$REPO/private-vulnerability-reporting" --silent
gh api -X PATCH "repos/$REPO" --silent --input - <<'JSON'
{ "security_and_analysis": {
    "secret_scanning": { "status": "enabled" },
    "secret_scanning_push_protection": { "status": "enabled" } } }
JSON

echo "==> Environment 'release': chave do GitHub App do release-please, só para a main"
# Cria o environment e a regra de branch; os valores (client ID e chave) o
# dono cadastra no painel (docs/ci.md). PUT é idempotente.
gh api -X PUT "repos/$REPO/environments/release" --silent --input - <<'JSON'
{ "deployment_branch_policy": { "protected_branches": false, "custom_branch_policies": true } }
JSON
ensure_deploy_policy() { # environment, nome, branch|tag
  local existing
  existing=$(gh api "repos/$REPO/environments/$1/deployment-branch-policies" \
    --jq '.branch_policies[] | "\(.type // "branch"):\(.name)"')
  if ! grep -qx "$3:$2" <<<"$existing"; then
    gh api -X POST "repos/$REPO/environments/$1/deployment-branch-policies" --silent \
      -f name="$2" -f type="$3"
  fi
}
ensure_deploy_policy release main branch

echo "==> Environment 'production': deploy hook do Render, com sua aprovação a cada deploy"
# Revisor obrigatório = o dono do repositório (ADRs 0013 e 0019). Sem
# prevent_self_review: num projeto de uma pessoa só, quem aprova é quem fez a
# release. Só a main (workflow_dispatch) e as tags vX.Y.Z (release) podem usar
# o environment; uma branch qualquer não lê o hook. Os valores (secret
# RENDER_DEPLOY_HOOK_URL e variável PRODUCTION_URL) o dono cadastra
# (docs/deploy.md).
owner_login="${REPO%%/*}"
owner_id=$(gh api "users/$owner_login" --jq .id)
gh api -X PUT "repos/$REPO/environments/production" --silent --input - <<JSON
{ "wait_timer": 0,
  "prevent_self_review": false,
  "reviewers": [ { "type": "User", "id": $owner_id } ],
  "deployment_branch_policy": { "protected_branches": false, "custom_branch_policies": true } }
JSON
ensure_deploy_policy production main branch
ensure_deploy_policy production 'v*' tag

echo "==> Ruleset 'main': só entra por PR, histórico linear, sem force push nem exclusão"
checks_json="[]"
if [ -n "$REQUIRED_CHECKS" ]; then
  checks_json=$(printf '%s' "$REQUIRED_CHECKS" | tr ',' '\n' | sed 's/^ *//;s/ *$//;/^$/d' \
    | sed "s/.*/{\"context\":\"&\",\"integration_id\":$ACTIONS_APP_ID}/" | paste -sd, - | sed 's/^/[/;s/$/]/')
  echo "    checks obrigatórios: $REQUIRED_CHECKS"
fi
status_rule=""
if [ "$checks_json" != "[]" ]; then
  status_rule=",{\"type\":\"required_status_checks\",\"parameters\":{\"strict_required_status_checks_policy\":true,\"required_status_checks\":$checks_json}}"
fi
ruleset=$(cat <<JSON
{
  "name": "main",
  "target": "branch",
  "enforcement": "active",
  "bypass_actors": [],
  "conditions": { "ref_name": { "include": ["~DEFAULT_BRANCH"], "exclude": [] } },
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    { "type": "required_linear_history" },
    { "type": "pull_request", "parameters": {
        "required_approving_review_count": 0,
        "dismiss_stale_reviews_on_push": false,
        "require_code_owner_review": false,
        "require_last_push_approval": false,
        "required_review_thread_resolution": true } }
    $status_rule
  ]
}
JSON
)
existing=$(gh api "repos/$REPO/rulesets" --jq '.[] | select(.name=="main") | .id')
if [ -n "$existing" ]; then
  printf '%s' "$ruleset" | gh api -X PUT "repos/$REPO/rulesets/$existing" --silent --input -
  echo "    ruleset atualizado (id $existing)"
else
  printf '%s' "$ruleset" | gh api -X POST "repos/$REPO/rulesets" --silent --input -
  echo "    ruleset criado"
fi

echo "==> Rótulo 'e2e': no PR, dispara o smoke Playwright (.github/workflows/e2e.yml)"
gh label create e2e --repo "$REPO" --force \
  --color 1d76db --description "Roda o smoke E2E (Playwright) neste PR"

echo "==> Pronto. Confira em https://github.com/$REPO/settings/rules"
