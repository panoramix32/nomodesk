#!/usr/bin/env bash
# Restore drill: prove the newest backup is restorable WITHOUT touching production. Restores it into a throwaway
# Postgres container (same image as production), runs sanity queries, removes the container. Exit 0 = restorable.
#
# Usage: bash deploy/restore-drill.sh [backup.sql.gz[.age]]     (default: newest backup in BACKUP_DIR)
#   AGE_IDENTITY=<file>   needed for .age backups
#   DRILL_MIN_TABLES=1    minimum number of tables expected in schema public (default 1)
#   DRILL_SQL=<file>      extra SQL checks; each statement must return the single value t (true)
#   DRILL_IMAGE=<image>   override the Postgres image (default: the db image pinned in docker/compose.prod.yml)
# Schedule weekly (see: bash deploy/backup.sh --print-cron). Needs only docker; runs anywhere the backups are.
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck source=deploy/lib.sh
. deploy/lib.sh
ENV_FILE="${DEPLOY_ENV_FILE:-deploy/.env}"

SLUG="$(cfg APP_SLUG app)"
DIR="$(cfg BACKUP_DIR deploy/backups)"
FILE="${1:-}"
if [ -z "$FILE" ]; then
  shopt -s nullglob
  cands=("$DIR/${SLUG}-"*.sql.gz "$DIR/${SLUG}-"*.sql.gz.age)
  shopt -u nullglob
  [ "${#cands[@]}" -gt 0 ] || die "no backups found in $DIR"
  # shellcheck disable=SC2012
  FILE="$(ls -1t -- "${cands[@]}" | head -n 1)"
fi
[ -f "$FILE" ] || die "backup not found: $FILE"
IMAGE="${DRILL_IMAGE:-$(sed -n 's/^[[:space:]]*image:[[:space:]]*\(postgres:[^[:space:]]*\).*/\1/p' docker/compose.prod.yml | head -n 1)}"
[ -n "$IMAGE" ] || die "could not determine the Postgres image (set DRILL_IMAGE)"
MIN_TABLES="${DRILL_MIN_TABLES:-1}"

NAME="forge-restore-drill-$$"
PLAIN="$(mktemp "${TMPDIR:-/tmp}/forge-drill.XXXXXX")"
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; rm -f "$PLAIN"; }
trap cleanup EXIT

case "$FILE" in
  *.age)
    [ -n "${AGE_IDENTITY:-}" ] || die "encrypted backup: set AGE_IDENTITY=<identity file>"
    age -d -i "$AGE_IDENTITY" -o "$PLAIN" "$FILE" || die "decryption failed" ;;
  *) cp "$FILE" "$PLAIN" ;;
esac
gzip -t "$PLAIN" 2>/dev/null || die "not a valid gzip file: $FILE"

log "drill: restoring $FILE into a throwaway $IMAGE container"
docker run -d --name "$NAME" -e POSTGRES_PASSWORD=drill -e POSTGRES_USER=drill -e POSTGRES_DB=drill \
  --tmpfs /var/lib/postgresql/data "$IMAGE" >/dev/null
ready=0
for _ in $(seq 1 60); do
  # pg_isready over TCP: the entrypoint's temporary init server listens on the socket only.
  if docker exec "$NAME" pg_isready -h 127.0.0.1 -U drill -d drill >/dev/null 2>&1; then ready=1; break; fi
  sleep 1
done
[ "$ready" = 1 ] || die "throwaway postgres did not become ready"

psql_drill() { docker exec -i "$NAME" psql -X -q -v ON_ERROR_STOP=1 -h 127.0.0.1 -U drill -d drill "$@"; }

start=$(date +%s)
gzip -dc "$PLAIN" | psql_drill --single-transaction >/dev/null || die "restore failed — this backup is NOT restorable"
log "restore completed in $(( $(date +%s) - start ))s"

tables="$(psql_drill -At -c "select count(*) from information_schema.tables where table_schema='public' and table_type='BASE TABLE'")"
log "tables in public: $tables"
[ "$tables" -ge "$MIN_TABLES" ] || die "expected at least $MIN_TABLES table(s) in schema public, found $tables"

migr=-1
if [ "$(psql_drill -At -c "select to_regclass('drizzle.__drizzle_migrations') is not null")" = t ]; then
  migr="$(psql_drill -At -c "select count(*) from drizzle.__drizzle_migrations")"
fi
if [ "$migr" = -1 ]; then warn "no drizzle.__drizzle_migrations table (fine if the app does not use drizzle-kit migrations)"
elif [ "$migr" -lt 1 ]; then die "drizzle migrations table is empty"
else log "drizzle migrations applied: $migr"; fi

log "largest tables (estimated rows):"
psql_drill -At -F ' ' -c "select relname, n_live_tup from pg_stat_user_tables order by n_live_tup desc limit 5" | sed 's/^/  /' || true

if [ -n "${DRILL_SQL:-}" ]; then
  [ -f "$DRILL_SQL" ] || die "DRILL_SQL file not found: $DRILL_SQL"
  out="$(psql_drill -At < "$DRILL_SQL")" || die "DRILL_SQL checks errored"
  if printf '%s\n' "$out" | grep -qv '^t$'; then die "DRILL_SQL check returned a non-true value: $(printf '%s' "$out" | tr '\n' ' ')"; fi
  log "DRILL_SQL checks passed"
fi
log "restore drill PASSED for $FILE"
