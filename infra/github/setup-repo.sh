#!/usr/bin/env bash
# Configura um repositório GitHub com as práticas do projeto.
# Idempotente: pode rodar de novo a qualquer momento (atualiza em vez de duplicar).
#
#   bash infra/github/setup-repo.sh alanbbarros/finance
#   REQUIRED_CHECKS="build,test" bash infra/github/setup-repo.sh alanbbarros/finance
#
# Requer: gh autenticado com permissão de admin no repositório.
set -euo pipefail

REPO="${1:?uso: setup-repo.sh <dono/repo>}"
# Checks de CI que precisam passar para o merge (nomes dos jobs). Vazio até a
# Fase 4 criar o workflow de PR.
REQUIRED_CHECKS="${REQUIRED_CHECKS:-}"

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
if ! gh api "repos/$REPO/environments/release/deployment-branch-policies" \
  --jq '.branch_policies[].name' | grep -qx main; then
  gh api -X POST "repos/$REPO/environments/release/deployment-branch-policies" --silent \
    -f name=main -f type=branch
fi

echo "==> Ruleset 'main': só entra por PR, histórico linear, sem force push nem exclusão"
checks_json="[]"
if [ -n "$REQUIRED_CHECKS" ]; then
  checks_json=$(printf '%s' "$REQUIRED_CHECKS" | tr ',' '\n' | sed 's/.*/{"context":"&"}/' | paste -sd, - | sed 's/^/[/;s/$/]/')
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

echo "==> Pronto. Confira em https://github.com/$REPO/settings/rules"
