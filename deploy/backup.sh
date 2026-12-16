#!/usr/bin/env bash
# Verified Postgres backup (+ storage volume when the "storage" profile is on), local rotation, optional age
# encryption and offsite copy (rclone). Run ON the VPS from the checkout.
#
# Usage: bash deploy/backup.sh [label]        label: nightly | manual (default) | pre-v1.2.3 ...
#        bash deploy/backup.sh --print-cron   print the crontab lines to install (crontab -e)
#
# A dump only counts once it is complete: pg_dump -> temp file -> gzip integrity check -> minimum size ->
# "dump complete" trailer -> (encrypt) -> atomic rename. Failed dumps never enter the rotation.
# Settings (environment or deploy/.env): BACKUP_DIR (deploy/backups), BACKUP_KEEP (14), BACKUP_MIN_BYTES (200),
#   RCLONE_REMOTE (e.g. b2:bucket/app), BACKUP_REQUIRE_OFFSITE (0|1), AGE_RECIPIENT (age1...), COMPOSE_PROFILES,
#   BACKUP_ALLOW_PLAINTEXT_OFFSITE (0|1).
# Off-host copies are encrypted (SPEC §11.4 item 4): with RCLONE_REMOTE set and AGE_RECIPIENT empty the local backup is
# still made, but the offsite copy is REFUSED (exit 3) unless BACKUP_ALLOW_PLAINTEXT_OFFSITE=1 is set explicitly.
# Exit codes: 0 ok · 1 backup failed · 3 backup kept locally but the required offsite copy failed/missing/refused.
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck source=deploy/lib.sh
. deploy/lib.sh
ENV_FILE="${DEPLOY_ENV_FILE:-deploy/.env}"

if [ "${1:-}" = "--print-cron" ]; then
  root="$(pwd)"
  cat <<EOF
# Forge backups for $(cfg APP_SLUG app) — install with: crontab -e   (server time; adjust as needed)
15 3 * * * cd '$root' && bash deploy/backup.sh nightly >> deploy/backups/backup.log 2>&1
# Weekly restore drill: restores the newest backup into a throwaway container and runs sanity queries.
45 4 * * 0 cd '$root' && bash deploy/restore-drill.sh >> deploy/backups/restore-drill.log 2>&1
EOF
  exit 0
fi

[ -f "$ENV_FILE" ] || die "$ENV_FILE not found (copy deploy/.env.example and fill it in)"
LABEL="$(printf '%s' "${1:-manual}" | tr -c 'A-Za-z0-9._-' '-')"
SLUG="$(cfg APP_SLUG app)"
DIR="$(cfg BACKUP_DIR deploy/backups)"
KEEP="$(cfg BACKUP_KEEP 14)"
MIN_BYTES="$(cfg BACKUP_MIN_BYTES 200)"
RCLONE_REMOTE="$(cfg RCLONE_REMOTE '')"
REQUIRE_OFFSITE="$(cfg BACKUP_REQUIRE_OFFSITE 0)"
AGE_RECIPIENT="$(cfg AGE_RECIPIENT '')"
ALLOW_PLAINTEXT_OFFSITE="$(cfg BACKUP_ALLOW_PLAINTEXT_OFFSITE 0)"
case "$ALLOW_PLAINTEXT_OFFSITE" in 0 | 1) ;; *) die "BACKUP_ALLOW_PLAINTEXT_OFFSITE must be 0 or 1" ;; esac
# offsite_plaintext_refused -> 0 when an offsite copy is configured but would leave this host unencrypted.
offsite_plaintext_refused() { [ -n "$RCLONE_REMOTE" ] && [ -z "$AGE_RECIPIENT" ] && [ "$ALLOW_PLAINTEXT_OFFSITE" != 1 ]; }
if offsite_plaintext_refused; then
  warn "RCLONE_REMOTE is set but AGE_RECIPIENT is empty: the local backup will be made, the offsite copy will be REFUSED"
fi
case "$KEEP" in '' | *[!0-9]*) die "BACKUP_KEEP must be a number" ;; esac
[ "$KEEP" -ge 1 ] || die "BACKUP_KEEP must be >= 1"

mkdir -p "$DIR"; chmod 700 "$DIR" 2>/dev/null || true
umask 077
TS="$(date -u +%Y%m%dT%H%M%SZ)"
BASE="$DIR/${SLUG}-${TS}-${LABEL}"
TMP_DB="$DIR/.tmp-db-$$.sql.gz"; TMP_ST="$DIR/.tmp-storage-$$.tar.gz"; TMP_ENC="$DIR/.tmp-enc-$$"
trap 'rm -f "$TMP_DB" "$TMP_ST" "$TMP_ENC"' EXIT

service_running db || die "service \"db\" is not running — nothing to back up (start it: docker compose ... up -d db)"

# --- 1. Database ------------------------------------------------------------------------------------------------
log "dumping database"
# Credentials come from the db container's own environment; nothing secret passes through this script.
if ! compose exec -T db sh -c 'exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --no-privileges --clean --if-exists' \
  | gzip -9 > "$TMP_DB"; then
  die "pg_dump failed — previous backups untouched, nothing rotated"
fi
gzip -t "$TMP_DB" 2>/dev/null || die "backup is not a valid gzip stream — discarded"
size="$(wc -c < "$TMP_DB" | tr -d ' ')"
[ "$size" -ge "$MIN_BYTES" ] || die "backup is only $size bytes (< BACKUP_MIN_BYTES=$MIN_BYTES) — discarded"
gzip -dc "$TMP_DB" | tail -n 20 | grep -q 'PostgreSQL database dump complete' \
  || die "dump has no 'PostgreSQL database dump complete' trailer (truncated?) — discarded"

# finalize TMP DEST -> encrypt when AGE_RECIPIENT is set, then rename atomically. Prints the final path.
finalize() {
  local src="$1" dest="$2"
  if [ -n "$AGE_RECIPIENT" ]; then
    command -v age >/dev/null || die "AGE_RECIPIENT is set but 'age' is not installed (apt install age)"
    age -r "$AGE_RECIPIENT" -o "$TMP_ENC" "$src" || die "age encryption failed"
    mv -f "$TMP_ENC" "$dest.age"; rm -f "$src"; printf '%s' "$dest.age"
  else
    mv -f "$src" "$dest"; printf '%s' "$dest"
  fi
}
DB_FILE="$(finalize "$TMP_DB" "$BASE.sql.gz")"
log "database backup -> $DB_FILE ($size bytes compressed)"
FILES=("$DB_FILE")

# --- 2. Object storage volume (profile "storage") -----------------------------------------------------------------
if profile_enabled storage; then
  if service_running storage; then
    log "backing up storage volumes"
    sid="$(compose ps -q storage | head -n 1)"
    compose exec -T storage /garage meta snapshot --all >/dev/null 2>&1 || warn "garage meta snapshot failed; archiving live metadata"
    img="$(docker inspect --format '{{.Config.Image}}' "$(compose ps -q db | head -n 1)")"
    docker run --rm --volumes-from "$sid:ro" --entrypoint tar "$img" czf - -C /var/lib/garage meta data > "$TMP_ST" \
      || die "storage archive failed"
    gzip -t "$TMP_ST" 2>/dev/null || die "storage archive is not a valid gzip stream — discarded"
    ST_FILE="$(finalize "$TMP_ST" "$BASE.storage.tar.gz")"
    log "storage backup -> $ST_FILE"
    FILES+=("$ST_FILE")
  else
    warn "profile 'storage' enabled but the storage service is not running — storage NOT backed up"
  fi
fi

# --- 3. Rotation (only complete backups exist under these names) ----------------------------------------------------
rotate() { # rotate FILE... -> keep the KEEP newest (by mtime), delete the rest
  local n=0 f
  [ "$#" -gt 0 ] || return 0
  # shellcheck disable=SC2012
  ls -1t -- "$@" | while IFS= read -r f; do
    n=$((n + 1)); [ "$n" -le "$KEEP" ] || rm -f -- "$f"
  done
}
shopt -s nullglob
rotate "$DIR/${SLUG}-"*.sql.gz "$DIR/${SLUG}-"*.sql.gz.age
rotate "$DIR/${SLUG}-"*.storage.tar.gz "$DIR/${SLUG}-"*.storage.tar.gz.age
shopt -u nullglob

# --- 4. Offsite copy ------------------------------------------------------------------------------------------------
if offsite_plaintext_refused; then
  warn "=================================================================="
  warn "OFFSITE COPY REFUSED: AGE_RECIPIENT is empty, so the dump and the"
  warn "attachments would leave this server UNENCRYPTED (SPEC §11.4 item 4)."
  warn "Set AGE_RECIPIENT=age1... in $ENV_FILE (see docs/deploy.md)."
  warn "The backup exists ONLY on this server until then."
  warn "=================================================================="
  exit 3
elif [ -n "$RCLONE_REMOTE" ]; then
  if [ -z "$AGE_RECIPIENT" ]; then
    warn "=================================================================="
    warn "BACKUP_ALLOW_PLAINTEXT_OFFSITE=1: copying UNENCRYPTED backups to"
    warn "$RCLONE_REMOTE. Not acceptable for real client data."
    warn "=================================================================="
  fi
  command -v rclone >/dev/null || { warn "RCLONE_REMOTE set but rclone is not installed"; exit 3; }
  for f in "${FILES[@]}"; do
    rclone copy --immutable "$f" "$RCLONE_REMOTE" || { warn "offsite copy of $f to $RCLONE_REMOTE FAILED"; exit 3; }
  done
  log "offsite copy -> $RCLONE_REMOTE (retention there: configure bucket lifecycle rules)"
elif [ "$REQUIRE_OFFSITE" = 1 ]; then
  warn "=================================================================="
  warn "BACKUP_REQUIRE_OFFSITE=1 but RCLONE_REMOTE is not set."
  warn "The backup exists ONLY on this server: a disk loss loses everything."
  warn "=================================================================="
  exit 3
else
  warn "no offsite copy (set RCLONE_REMOTE in deploy/.env); backups live only on this server"
fi
log "backup complete"
