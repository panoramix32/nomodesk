#!/usr/bin/env bash
# Restore a backup made by deploy/backup.sh into the running production stack. DESTRUCTIVE: replaces the current
# database contents (and storage volumes with --storage). Run ON the VPS from the checkout.
#
# Usage: bash deploy/restore.sh <backup.sql.gz[.age]> --yes [--no-safety-backup]
#        bash deploy/restore.sh --storage <backup.storage.tar.gz[.age]> --yes
#   Without --yes it only prints what would happen (exit 2).
#   Encrypted (.age) backups need AGE_IDENTITY=<path to the age identity file>.
# Steps (database): verify the file -> safety backup of the current DB (label pre-restore) -> stop api+web ->
#   psql with ON_ERROR_STOP in a single transaction -> start api+web and wait for healthy.
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck source=deploy/lib.sh
. deploy/lib.sh
ENV_FILE="${DEPLOY_ENV_FILE:-deploy/.env}"

MODE=db; FILE=""; YES=0; SAFETY=1
while [ "$#" -gt 0 ]; do
  case "$1" in
    --yes) YES=1 ;;
    --storage) MODE=storage ;;
    --no-safety-backup) SAFETY=0 ;;
    -h | --help) sed -n '2,12p' "$0"; exit 0 ;;
    -*) die "unknown option $1" 2 ;;
    *) [ -z "$FILE" ] || die "only one backup file" 2; FILE="$1" ;;
  esac
  shift
done
[ -n "$FILE" ] || die "usage: restore.sh <backup file> --yes   (see --help)" 2
[ -f "$FILE" ] || die "backup file not found: $FILE"
[ -f "$ENV_FILE" ] || die "$ENV_FILE not found"

PLAIN="$(mktemp "${TMPDIR:-/tmp}/forge-restore.XXXXXX")"
trap 'rm -f "$PLAIN"' EXIT
case "$FILE" in
  *.age)
    [ -n "${AGE_IDENTITY:-}" ] || die "encrypted backup: set AGE_IDENTITY=<identity file>"
    command -v age >/dev/null || die "'age' is not installed"
    age -d -i "$AGE_IDENTITY" -o "$PLAIN" "$FILE" || die "decryption failed" ;;
  *) cp "$FILE" "$PLAIN" ;;
esac
gzip -t "$PLAIN" 2>/dev/null || die "$FILE is not a valid gzip file"
if [ "$MODE" = db ]; then
  gzip -dc "$PLAIN" | tail -n 20 | grep -q 'PostgreSQL database dump complete' || die "$FILE is not a complete pg_dump"
fi

if [ "$YES" != 1 ]; then
  echo "DRY RUN — would restore $MODE from $FILE into project '$(cfg APP_SLUG app)' using $ENV_FILE."
  [ "$MODE" = db ] && echo "  1. safety backup (unless --no-safety-backup)  2. stop api web  3. psql restore  4. start api web"
  [ "$MODE" = storage ] && echo "  1. stop storage  2. replace storage volumes with the archive  3. start storage"
  echo "Re-run with --yes to proceed."
  exit 2
fi

if [ "$MODE" = storage ]; then
  sid="$(compose ps -a -q storage | head -n 1)"
  [ -n "$sid" ] || die "no storage container (enable COMPOSE_PROFILES=storage and run: docker compose ... up -d storage)"
  img="$(docker inspect --format '{{.Config.Image}}' "$(compose ps -q db | head -n 1)")"
  log "stopping storage"; compose stop storage
  log "restoring storage volumes"
  docker run --rm -i --volumes-from "$sid" --entrypoint sh "$img" -c \
    'rm -rf /var/lib/garage/meta/* /var/lib/garage/data/* && tar xzf - -C /var/lib/garage' < "$PLAIN" \
    || die "storage restore failed (storage stopped; inspect before restarting)"
  compose up -d --wait storage
  log "storage restored from $FILE"
  exit 0
fi

service_running db || die "service \"db\" is not running (start it: docker compose ... up -d --wait db)"
if [ "$SAFETY" = 1 ]; then
  log "safety backup of the current database"
  bash deploy/backup.sh pre-restore || { rc=$?; [ "$rc" = 3 ] || die "safety backup failed — aborting restore"; }
fi
log "stopping api and web"
compose stop api web || true
log "restoring database from $FILE"
if ! gzip -dc "$PLAIN" | compose exec -T db sh -c \
  'exec psql -X -q -v ON_ERROR_STOP=1 --single-transaction -U "$POSTGRES_USER" -d "$POSTGRES_DB" >/dev/null'; then
  warn "restore FAILED — the transaction was rolled back; database unchanged. Restarting api and web."
  compose up -d --wait api web || true
  exit 1
fi
log "starting api and web"
compose up -d --wait api web
log "database restored from $FILE"
