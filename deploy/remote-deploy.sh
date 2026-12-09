#!/usr/bin/env bash
# Deploy do ChatMundi (Chatwoot) numa VPS, executado pela esteira via SSH:
#
#   bash <dir>/.chatmundi-deploy.sh <dir> <projeto> <imagem> <porta>
#
# A esteira copia este script para <dir>/.chatmundi-deploy.sh e o compose
# versionado (deploy/<env>/docker-compose.yml) para <dir>/docker-compose.ci.yml
# antes de rodar. (Não usamos `ssh ... bash -s < script`: o `docker compose run`
# leria o resto do script pelo stdin.)
#
# Passos: pull da imagem → migrations (db:chatwoot_prepare) → up -d rails/sidekiq
# → healthcheck em http://127.0.0.1:<porta>/api. Se o healthcheck falhar, volta
# rails e sidekiq para a imagem anterior (registrada em <dir>/.deployed_tag) e
# termina com erro.
#
# Atenção: o rollback automático troca só a IMAGEM. Migrations já aplicadas não
# são revertidas (o Chatwoot não tem down seguro); por isso migrations do fork
# devem ser compatíveis com a versão anterior (expansão primeiro).
#
# Também pode ser rodado à mão na VPS para um rollback/redeploy pontual:
#   bash .chatmundi-deploy.sh /opt/crmundi/chatmundi chatmundi ghcr.io/metamundisoft/chatwoot:dev-abc1234 3000

set -euo pipefail

if [ "$#" -ne 4 ]; then
  echo "uso: $0 <dir> <projeto-compose> <imagem> <porta-host-rails>" >&2
  exit 2
fi

DEPLOY_DIR="$1"
PROJECT="$2"
IMAGE="$3"
PORT="$4"

COMPOSE_FILE="docker-compose.ci.yml"
RAILS_SERVICE="chatmundi-rails"
SIDEKIQ_SERVICE="chatmundi-sidekiq"
HEALTH_URL="http://127.0.0.1:${PORT}/api"
HEALTH_TIMEOUT_SECONDS=180
TAG_FILE=".deployed_tag"
HISTORY_FILE=".deploy_history"
IMAGE_REPO="ghcr.io/metamundisoft/chatwoot"

cd "$DEPLOY_DIR"

if [ ! -f "$COMPOSE_FILE" ] || [ ! -f .env ]; then
  echo "ERRO: $DEPLOY_DIR precisa ter $COMPOSE_FILE e .env" >&2
  exit 1
fi

# Garante um deploy por vez nesta VPS, mesmo se alguém rodar o script à mão em
# paralelo com a esteira (a esteira já serializa por environment).
exec 9>"$DEPLOY_DIR/.deploy.lock"
if ! flock -w 600 9; then
  echo "ERRO: outro deploy segura $DEPLOY_DIR/.deploy.lock há mais de 10 min" >&2
  exit 1
fi

PREVIOUS_IMAGE="$(cat "$TAG_FILE" 2>/dev/null || true)"

log() { echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] $*"; }

compose() {
  # -p fixo: o projeto TEM de ser o mesmo do compose antigo, senão o compose
  # cria containers/volumes novos em vez de atualizar os existentes.
  CHATWOOT_IMAGE="$1" docker compose -p "$PROJECT" -f "$COMPOSE_FILE" "${@:2}"
}

wait_healthy() {
  local deadline=$((SECONDS + HEALTH_TIMEOUT_SECONDS))
  while [ "$SECONDS" -lt "$deadline" ]; do
    if curl -fsS -o /dev/null --max-time 5 "$HEALTH_URL"; then
      return 0
    fi
    sleep 5
  done
  return 1
}

log "deploy de $IMAGE em $DEPLOY_DIR (projeto $PROJECT); anterior: ${PREVIOUS_IMAGE:-<nenhuma>}"

log "pull da imagem"
compose "$IMAGE" pull "$RAILS_SERVICE" "$SIDEKIQ_SERVICE"

# Migrations ANTES de trocar os containers: se falharem, nada muda no ar.
# --no-deps: não mexe em postgres/redis (em dev eles estão no mesmo compose).
log "migrations (db:chatwoot_prepare)"
compose "$IMAGE" run --rm -T --no-deps "$RAILS_SERVICE" bundle exec rails db:chatwoot_prepare

log "subindo rails e sidekiq"
compose "$IMAGE" up -d --no-deps "$RAILS_SERVICE" "$SIDEKIQ_SERVICE"

log "healthcheck em $HEALTH_URL (até ${HEALTH_TIMEOUT_SECONDS}s)"
if wait_healthy; then
  echo "$IMAGE" > "$TAG_FILE.tmp" && mv "$TAG_FILE.tmp" "$TAG_FILE"
  echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) ok $IMAGE" >> "$HISTORY_FILE"
  log "deploy OK: $IMAGE"

  # Libera disco: mantém só a imagem atual e a anterior deste repositório.
  docker images "$IMAGE_REPO" --format '{{.Repository}}:{{.Tag}}' \
    | grep -vxF -e "$IMAGE" -e "${PREVIOUS_IMAGE:-$IMAGE}" \
    | xargs -r docker rmi >/dev/null 2>&1 || true
  docker image prune -f >/dev/null 2>&1 || true
  exit 0
fi

log "ERRO: healthcheck falhou para $IMAGE"
echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) falhou $IMAGE" >> "$HISTORY_FILE"
compose "$IMAGE" logs --tail 80 "$RAILS_SERVICE" || true

if [ -z "$PREVIOUS_IMAGE" ]; then
  log "sem $TAG_FILE: não há imagem anterior registrada, rollback manual (ver deploy/README.md)"
  exit 1
fi

log "rollback para $PREVIOUS_IMAGE"
compose "$PREVIOUS_IMAGE" up -d --no-deps "$RAILS_SERVICE" "$SIDEKIQ_SERVICE"
if wait_healthy; then
  echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) rollback $PREVIOUS_IMAGE" >> "$HISTORY_FILE"
  log "rollback OK: no ar com $PREVIOUS_IMAGE"
else
  log "ERRO: rollback para $PREVIOUS_IMAGE também não respondeu — intervenção manual"
fi
exit 1
