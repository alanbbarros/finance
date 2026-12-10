#!/usr/bin/env bash
# Cria (ou atualiza) o serviço de produção do Finance no Render (ADRs 0017,
# 0020 e 0021) pela API do Render. Idempotente: rodar de novo não duplica o
# serviço nem o Environment Group; só atualiza os valores informados.
#
#   RENDER_API_KEY=... IMAGE_TAG=0.3.0 bash infra/render/setup.sh
#   DRY_RUN=1 IMAGE_TAG=0.3.0 bash infra/render/setup.sh   # não chama a API
#
# O que faz:
#   1. Environment Group "finance-prod" com as variáveis do app (cria ou
#      atualiza; segredos nunca são exibidos);
#   2. web service "finance": plano Free, região Virgínia, imagem pública do
#      GHCR, health check no liveness, sem auto-deploy (o deploy vem da
#      release, pelo deploy hook);
#   3. liga o grupo ao serviço e dispara um deploy com a imagem pedida.
#
# Valores: cada variável do app é lida do ambiente com o MESMO nome que o app
# usa (SPRING_DATASOURCE_URL, GOOGLE_CLIENT_SECRET...). Se faltar, o script
# pergunta (segredos sem eco na tela). Num grupo que já existe, deixar em
# branco mantém o valor atual. O jeito mais curto de trazer as do banco:
#   eval "$(bash infra/neon/setup.sh --env)"
#
# Requer: curl, jq e uma API key do Render (Account Settings > API Keys).
# A key dá acesso à conta inteira: use só aqui, nunca no GitHub, e revogue
# depois do setup (o deploy usa o deploy hook, ADR 0020).
set -euo pipefail

API="https://api.render.com/v1"
SERVICE_NAME="${RENDER_SERVICE_NAME:-finance}"
GROUP_NAME="${RENDER_ENV_GROUP:-finance-prod}"
REGION="virginia" # junto do Neon em us-east-1 (ADRs 0017 e 0018)
IMAGE_REPO="${IMAGE_REPO:-ghcr.io/alanbbarros/finance}"
IMAGE_TAG="${IMAGE_TAG:?informe IMAGE_TAG, a versão já publicada no GHCR (ex.: 0.3.0)}"
HEALTH_PATH="/api/actuator/health/liveness" # não toca no banco (ADR 0018)
DRY_RUN="${DRY_RUN:-0}"

# Fixas, não secretas. PORT diz ao Render em que porta o app escuta (o padrão
# dele é 10000; a imagem escuta em 8080, SERVER_PORT no Dockerfile).
FIXED_VARS=(SPRING_PROFILES_ACTIVE=prod PORT=8080)
# Informadas por você. Sufixo ":secret" = lida sem eco e nunca exibida.
INPUT_VARS=(
  SPRING_DATASOURCE_URL
  SPRING_DATASOURCE_USERNAME
  SPRING_DATASOURCE_PASSWORD:secret
  GOOGLE_CLIENT_ID
  GOOGLE_CLIENT_SECRET:secret
  APP_OWNER_EMAIL
)

NO_OBJ='{}' # padrão para o jq quando a busca não acha nada
log() { printf '%s\n' "$*" >&2; }
die() { log "ERRO: $*"; exit 1; }

command -v jq >/dev/null || die "instale o jq (winget install jqlang.jq)."
# O jq do Windows (winget) termina as linhas com \r\n; no Git Bash o \r
# grudaria nos ids e quebraria as chamadas seguintes. Todo jq passa por aqui.
jq() { command jq "$@" | tr -d '\r'; }
command -v curl >/dev/null || die "curl não encontrado."
[[ "$IMAGE_TAG" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "IMAGE_TAG deve ser X.Y.Z (sem o v)."
if [ "$DRY_RUN" != "1" ]; then
  [ -n "${RENDER_API_KEY:-}" ] || die "exporte RENDER_API_KEY (Account Settings > API Keys)."
fi
IMAGE="$IMAGE_REPO:$IMAGE_TAG"

# api MÉTODO CAMINHO [CORPO-JSON]: devolve o corpo; falha com a mensagem da
# API. A key vai num arquivo de cabeçalho temporário, fora da linha de
# comando (que outros processos da máquina conseguem listar).
hdr=$(mktemp)
trap 'rm -f "$hdr"' EXIT
[ "$DRY_RUN" = "1" ] || printf 'Authorization: Bearer %s\n' "$RENDER_API_KEY" >"$hdr"
api() {
  local method="$1" path="$2" body="${3:-}"
  if [ "$DRY_RUN" = "1" ]; then
    # Corpo com os valores de envVars/value mascarados.
    log "[dry-run] $method $path $(jq -c '(.. | objects | select(has("value")) | .value) |= "***"' <<<"${body:-$NO_OBJ}")"
    if [ "$method" = GET ]; then echo '[]'; else echo '{}'; fi
    return
  fi
  local out code
  out=$(mktemp)
  # Corpo pelo stdin: com segredos dentro, nunca na linha de comando do curl.
  code=$(printf '%s' "$body" | curl -sS -o "$out" -w '%{http_code}' -X "$method" "$API$path" \
    -H @"$hdr" -H 'Accept: application/json' -H 'Content-Type: application/json' \
    ${body:+--data-binary @-})
  if [ "${code:0:1}" != "2" ]; then
    log "ERRO: $method $path -> HTTP $code: $(jq -r '.message? // .' <"$out" 2>/dev/null || cat "$out")"
    rm -f "$out"
    exit 1
  fi
  cat "$out"
  rm -f "$out"
}

# --- Workspace --------------------------------------------------------------
if [ "$DRY_RUN" = "1" ]; then
  owner_id="${RENDER_OWNER_ID:-tea-dry-run}"
elif [ -n "${RENDER_OWNER_ID:-}" ]; then
  owner_id="$RENDER_OWNER_ID"
else
  owners=$(api GET "/owners?limit=20")
  if [ "$(jq length <<<"$owners")" != "1" ]; then
    log "Workspaces encontrados:"
    jq -r '.[].owner | "  \(.id)  \(.name) (\(.type))"' <<<"$owners" >&2
    die "mais de um workspace: exporte RENDER_OWNER_ID com o id do certo."
  fi
  owner_id=$(jq -r '.[0].owner.id' <<<"$owners")
fi
log "==> Workspace: $owner_id"

# --- Valores das variáveis ---------------------------------------------------
group=$(api GET "/env-groups?name=$GROUP_NAME&ownerId=$owner_id" \
  | jq -c --arg n "$GROUP_NAME" '[.[] | (.envGroup // .) | select(.name == $n)] | first // empty')
group_id=$(jq -r '.id // empty' <<<"${group:-$NO_OBJ}")

declare -A values=()
for kv in "${FIXED_VARS[@]}"; do values[${kv%%=*}]="${kv#*=}"; done
for spec in "${INPUT_VARS[@]}"; do
  name="${spec%%:*}"
  secret=0
  [ "$spec" != "$name" ] && secret=1
  val="${!name:-}"
  if [ -z "$val" ] && [ "$DRY_RUN" != "1" ]; then
    hint=""
    [ -n "$group_id" ] && hint=" (Enter mantém o valor atual)"
    if [ "$secret" = 1 ]; then
      read -rsp "$name$hint: " val </dev/tty
      echo >&2
    else
      read -rp "$name$hint: " val </dev/tty
    fi
  fi
  [ "$DRY_RUN" = "1" ] && [ -z "$val" ] && val="<$name>"
  if [ -z "$val" ]; then
    [ -n "$group_id" ] || die "$name é obrigatória na criação do grupo."
    log "    $name: mantida"
    continue
  fi
  values[$name]="$val"
  if [ "$secret" = 1 ]; then log "    $name: (definida)"; else log "    $name: $val"; fi
done

# --- Environment Group -------------------------------------------------------
if [ -z "$group_id" ]; then
  log "==> Criando o Environment Group '$GROUP_NAME'"
  # Segredos entram no jq por variável de ambiente (env.V), nunca como
  # argumento: argumento aparece na lista de processos.
  env_json=$(for k in "${!values[@]}"; do K="$k" V="${values[$k]}" jq -nc '{key:env.K,value:env.V}'; done | jq -sc .)
  body=$(jq -nc --arg n "$GROUP_NAME" --arg o "$owner_id" --argjson e "$env_json" \
    '{name:$n, ownerId:$o, envVars:$e}')
  group_id=$(api POST "/env-groups" "$body" | jq -r '.id // "evg-dry-run"')
else
  log "==> Atualizando o Environment Group '$GROUP_NAME' ($group_id)"
  for k in "${!values[@]}"; do
    api PUT "/env-groups/$group_id/env-vars/$k" "$(V="${values[$k]}" jq -nc '{value:env.V}')" >/dev/null
  done
fi

# --- Serviço -----------------------------------------------------------------
service=$(api GET "/services?name=$SERVICE_NAME&type=web_service&ownerId=$owner_id&limit=100" \
  | jq -c --arg n "$SERVICE_NAME" '[.[] | .service | select(.name == $n)] | first // empty')
service_id=$(jq -r '.id // empty' <<<"${service:-$NO_OBJ}")

if [ -z "$service_id" ]; then
  log "==> Criando o web service '$SERVICE_NAME' (Free, $REGION, $IMAGE)"
  # Sem registryCredentialId: a imagem é pública (ADR 0020). Se a criação
  # falhar ao puxar a imagem, confira a visibilidade do pacote no GHCR.
  body=$(jq -nc --arg n "$SERVICE_NAME" --arg o "$owner_id" --arg img "$IMAGE" \
    --arg r "$REGION" --arg h "$HEALTH_PATH" '{
      type: "web_service", name: $n, ownerId: $o,
      image: { ownerId: $o, imagePath: $img },
      autoDeployTrigger: "off",
      serviceDetails: { runtime: "image", plan: "free", region: $r,
                        healthCheckPath: $h, numInstances: 1 } }')
  created=$(api POST "/services" "$body")
  service_id=$(jq -r '(.service.id // .id) // "srv-dry-run"' <<<"$created")
  service=$(jq -c '(.service // .)' <<<"$created")
  # O Render já tenta um deploy na criação, antes de o grupo estar ligado; se
  # esse primeiro falhar por falta de variável, é esperado: o deploy abaixo
  # sobe com o grupo.
else
  log "==> Serviço '$SERVICE_NAME' já existe ($service_id)"
  plan=$(jq -r '.serviceDetails.plan // empty' <<<"$service")
  region=$(jq -r '.serviceDetails.region // empty' <<<"$service")
  [ "$plan" = "free" ] || log "AVISO: plano '$plan', não 'free' (ADR 0016: custo zero)."
  [ "$region" = "$REGION" ] || log "AVISO: região '$region', não '$REGION' (ADR 0017)."
fi

# --- Grupo ligado ao serviço e deploy ----------------------------------------
# Grupo recém-criado não tem ligação; o que já existia traz serviceLinks.
linked=$(jq -r --arg s "$service_id" '[.serviceLinks[]? | select(.id == $s)] | length' \
  <<<"${group:-$NO_OBJ}")
if [ "$linked" = "0" ]; then
  log "==> Ligando '$GROUP_NAME' ao serviço"
  api POST "/env-groups/$group_id/services/$service_id" >/dev/null
fi

log "==> Deploy de $IMAGE (variáveis novas só valem depois de um deploy)"
api POST "/services/$service_id/deploys" "$(jq -nc --arg i "$IMAGE" '{imageUrl:$i}')" >/dev/null

url=$(jq -r '.serviceDetails.url // empty' <<<"${service:-$NO_OBJ}")
log ""
log "Pronto. Próximos passos (docs/deploy.md):"
log "  - Acompanhe: https://dashboard.render.com/web/$service_id"
log "  - URL pública: ${url:-veja no painel}"
log "  - Copie o Deploy Hook (Settings > Deploy Hook) para o secret"
log "    RENDER_DEPLOY_HOOK_URL do environment 'production' do GitHub."
log "  - Revogue a API key se não for usar de novo."
