#!/usr/bin/env bash
# Versioned deploy, run ON the VPS from the repo checkout (deploy.yml checks out the tag first):
#   bash deploy/deploy.sh v1.2.0
# Order: validate -> lock -> backup (skipped when the db is not running, e.g. first deploy) -> pull images for the
# new version (nothing changes if this fails) -> record APP_VERSION in deploy/.env -> start db -> migrations ->
# up --wait -> smoke test. If the new containers do not become healthy or the smoke test fails, the previous
# APP_VERSION is restored and its images restarted; the script then exits 1.
#
# DATABASE MIGRATIONS ARE FORWARD-ONLY AND ARE NOT UNDONE BY A ROLLBACK. Every migration must be backward
# compatible with the previous release (expand -> deploy -> contract in a later release), so the old images keep
# working on the new schema. To return to an older schema, restore a backup: bash deploy/restore.sh <file> --yes
#
# Env overrides: DEPLOY_ENV_FILE (deploy/.env), DEPLOY_WAIT_TIMEOUT seconds (300),
#   DEPLOY_SMOKE_API_URL / DEPLOY_SMOKE_WEB_URL (default https://$API_DOMAIN and https://$WEB_DOMAIN).
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck source=deploy/lib.sh
. deploy/lib.sh
ENV_FILE="${DEPLOY_ENV_FILE:-deploy/.env}"

VERSION="${1:-}"
[[ "$VERSION" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "usage: deploy.sh vMAJOR.MINOR.PATCH (got '${VERSION}')" 2
[ -f "$ENV_FILE" ] || die "$ENV_FILE not found: cp deploy/.env.example $ENV_FILE, fill it in, chmod 600"
command -v docker >/dev/null || die "docker is not installed"

LOCK="deploy/.deploy.lock"
mkdir "$LOCK" 2>/dev/null || die "another deploy is running (if not, remove $LOCK)"
trap 'rmdir "$LOCK" 2>/dev/null || true' EXIT

PREV="$(envget APP_VERSION "$ENV_FILE")"
WAIT="${DEPLOY_WAIT_TIMEOUT:-300}"
API_DOMAIN="$(cfg API_DOMAIN '')"; WEB_DOMAIN="$(cfg WEB_DOMAIN '')"
SMOKE_API="${DEPLOY_SMOKE_API_URL:-https://$API_DOMAIN}"
SMOKE_WEB="${DEPLOY_SMOKE_WEB_URL:-https://$WEB_DOMAIN}"
log "deploying $VERSION (current: ${PREV:-none})"
# No AAAA records in version 0.1.0 (SEC-12, docs/deploy.md). A warning, not a refusal: the api copes, see there.
warn_aaaa_records "$API_DOMAIN" "$WEB_DOMAIN"

# 1. Backup — only possible when the database is already running (not on the very first deploy).
if service_running db; then
  rc=0; bash deploy/backup.sh "pre-$VERSION" || rc=$?
  case "$rc" in
    0) ;;
    3)
      # Same exit code for both; backup.sh refuses an unencrypted offsite copy (SPEC §11.4 item 4).
      if [ -n "$(cfg RCLONE_REMOTE '')" ] && [ -z "$(cfg AGE_RECIPIENT '')" ] && [ "$(cfg BACKUP_ALLOW_PLAINTEXT_OFFSITE 0)" != 1 ]; then
        warn "pre-deploy backup kept locally; offsite copy REFUSED (AGE_RECIPIENT is empty, see docs/deploy.md) — continuing"
      else
        warn "pre-deploy backup kept locally but the offsite copy failed or is not configured — continuing"
      fi
      ;;
    *) die "pre-deploy backup failed — aborting, nothing changed" ;;
  esac
else
  log "db is not running (first deploy?) — skipping the pre-deploy backup"
fi

# 2. Pull the new images. The shell variable overrides deploy/.env, which stays untouched until the pull succeeded.
log "pulling images for $VERSION"
APP_VERSION="$VERSION" compose pull --quiet || die "pull failed (tag pushed? docker login ghcr.io?) — nothing changed"
images="$(APP_VERSION="$VERSION" compose config --images api web)" || die "cannot resolve image names"
for img in $images; do
  docker image inspect "$img" >/dev/null 2>&1 || die "image $img is not available after pull — nothing changed"
done
envset APP_VERSION "$VERSION" "$ENV_FILE"

rollback() {
  warn "$1"
  if [ -z "$PREV" ] || [ "$PREV" = latest ] || [ "$PREV" = "$VERSION" ]; then
    envset APP_VERSION "${PREV:-latest}" "$ENV_FILE"
    warn "no previous release to roll back to — the stack needs manual attention: docker compose ... logs"
    exit 1
  fi
  warn "ROLLING BACK to $PREV (database migrations are NOT undone)"
  envset APP_VERSION "$PREV" "$ENV_FILE"
  if compose up -d --remove-orphans --wait --wait-timeout "$WAIT" && bash deploy/smoke.sh "$SMOKE_API" "$SMOKE_WEB"; then
    warn "rolled back to $PREV — deploy of $VERSION FAILED"
  else
    warn "ROLLBACK TO $PREV ALSO FAILED — manual intervention needed (logs: docker compose ... logs --tail 200)"
  fi
  exit 1
}

# 3. Database + migrations (new image, old containers keep serving until step 4).
compose up -d --wait --wait-timeout "$WAIT" db || rollback "database did not become healthy"
log "running migrations"
compose run --rm --no-deps api node dist/migrate.js || rollback "migrations failed"

# 4. Switch containers and wait for every healthcheck.
log "starting $VERSION"
compose up -d --remove-orphans --wait --wait-timeout "$WAIT" || rollback "containers did not become healthy"

# 5. End-to-end check through Caddy/HTTPS.
bash deploy/smoke.sh "$SMOKE_API" "$SMOKE_WEB" || rollback "smoke test failed"

docker image prune -f >/dev/null 2>&1 || true   # dangling layers only; tagged previous images stay for rollback
if [[ "$PREV" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] && [ "$PREV" != "$VERSION" ]; then
  log "deployed $VERSION (previous: $PREV; manual rollback: bash deploy/deploy.sh $PREV)"
else
  log "deployed $VERSION"
fi
