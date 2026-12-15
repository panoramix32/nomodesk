#!/usr/bin/env bash
# Build and boot the PRODUCTION compose stack locally (or in CI), smoke-test it, always tear it down.
# Proves (SPEC §8, §11.4 item 12): both Dockerfiles build from a clean checkout; Garage (profile "storage") is
# initialised with deploy/storage-init.sh; the migrations apply (every entry of the drizzle journal is recorded); the
# demo data seeds into the throwaway database (DEMO_MODE=true for that one-off seed container only; the running api
# keeps DEMO_MODE=false, checked through GET /config); the containers become healthy; Caddy routes to web and api;
# /health reports the database AND the storage as ok with STORAGE_DRIVER unset and S3_ENDPOINT set (the s3 default);
# `node dist/cli/storage-check.js` writes, reads back, compares and deletes a 1 MiB object through the S3 driver; a real
# upload through Caddy works (deploy/smoke-upload.mjs: sign in as the seeded admin, upload, download byte-identical,
# delete); /healthz and /signin are served; and no probe token reaches Caddy's output (stdout and stderr): /ical/
# tokens in origin and absolute form with the api up and with the api stopped (502, the error logger), and a token in a
# Referer header. Used by CI (job "prod") and the gate's release level.
#
# Usage: bash deploy/smoke-local.sh
#   SMOKE_ENV_FILE   env file for interpolation (default deploy/.env.example; never your real deploy/.env). Every
#                    *SECRET*/*PASSWORD*/*TOKEN* key gets a fresh random value in a throwaway copy: the api refuses
#                    placeholder secrets in production, and a smoke run must need neither a bypass flag nor a real secret.
#                    The copy also switches mail off (SMTP_URL empty), leaves STORAGE_DRIVER unset (the s3 default
#                    applies) and enables the storage profile.
#   SMOKE_HTTP_PORT  host port for Caddy on 127.0.0.1 (default: a free port)
#   SMOKE_KEEP=1     leave the stack running for debugging (prints the down command)
#   SMOKE_WAIT_TIMEOUT seconds for `up --wait` (default 300)
#   COMPOSE_SUBNET / COMPOSE_IP_RANGE / CADDY_IP  network of the throwaway stack (default: a random 172.31.2xx.0/24,
#                    so a smoke run does not collide with a production stack on the same host)
# Requirements: docker with compose v2.24+; curl; node 18+ (port picking, JSON checks, the upload check).
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck source=deploy/lib.sh
. deploy/lib.sh

ENV_FILE="${SMOKE_ENV_FILE:-deploy/.env.example}"
[ -f "$ENV_FILE" ] || die "env file $ENV_FILE not found"
[ -f docker/compose.smoke.yml ] || die "docker/compose.smoke.yml missing"
command -v docker >/dev/null || die "docker not installed"
docker info >/dev/null 2>&1 || die "docker daemon not reachable"
command -v node >/dev/null || die "node is required (the upload check deploy/smoke-upload.mjs)"

free_port() {
  if command -v node >/dev/null 2>&1; then
    node -e 'const s=require("net").createServer();s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close();});'
  else
    echo $(( 20000 + RANDOM % 40000 ))
  fi
}

rand_hex() {
  local h
  h="$(od -An -tx1 -N32 /dev/urandom 2>/dev/null | tr -d ' \n')"
  [ "${#h}" -eq 64 ] || h="$(node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("hex"))')"
  printf '%s' "$h"
}
SMOKE_ENV="$(mktemp "${TMPDIR:-/tmp}/forge-smoke-env.XXXXXX")"
# Git Bash: lib.sh turns MSYS path conversion off, so docker.exe would read /tmp/... as C:\tmp\... and miss the file.
# Hand compose the Windows form (C:/Users/.../Temp/...). No cygpath on Linux/macOS: the path is used as is.
if command -v cygpath >/dev/null 2>&1; then SMOKE_ENV="$(cygpath -m "$SMOKE_ENV")"; fi
while IFS= read -r line || [ -n "$line" ]; do
  line="${line%$'\r'}"
  if [[ "$line" =~ ^([A-Z0-9_]*(SECRET|PASSWORD|TOKEN)[A-Z0-9_]*)= ]]; then
    printf '%s=%s\n' "${BASH_REMATCH[1]}" "$(rand_hex)"
  elif [[ "$line" =~ ^(SMTP_URL|STORAGE_DRIVER|COMPOSE_PROFILES)= ]]; then
    : # replaced below
  else
    printf '%s\n' "$line"
  fi
done < "$ENV_FILE" > "$SMOKE_ENV"
# Mail off, storage on Garage through the s3 default (STORAGE_DRIVER unset, S3_ENDPOINT from the env file).
printf '%s\n' "SMTP_URL=" "STORAGE_DRIVER=" "COMPOSE_PROFILES=storage" >> "$SMOKE_ENV"

PROJECT="forge-smoke-$$"
export SMOKE_HTTP_PORT="${SMOKE_HTTP_PORT:-$(free_port | tr -d '\r')}"
# The shell environment wins over the env file in compose interpolation.
SUBNET_OCTET=$(( 200 + RANDOM % 50 ))
export COMPOSE_SUBNET="${COMPOSE_SUBNET:-172.31.$SUBNET_OCTET.0/24}"
export COMPOSE_IP_RANGE="${COMPOSE_IP_RANGE:-172.31.$SUBNET_OCTET.128/25}"
export CADDY_IP="${CADDY_IP:-172.31.$SUBNET_OCTET.10}"
export COMPOSE_PROFILES=storage
SC=(docker compose -p "$PROJECT" --env-file "$SMOKE_ENV" --profile storage -f docker/compose.prod.yml -f docker/compose.smoke.yml)
WAIT="${SMOKE_WAIT_TIMEOUT:-300}"

cleanup() {
  local rc=$?
  trap - EXIT INT TERM
  if [ "$rc" -ne 0 ]; then
    warn "smoke-local failed (exit $rc) — container status and last log lines:"
    "${SC[@]}" ps -a >&2 || true
    "${SC[@]}" logs --no-color --tail 80 >&2 || true
  fi
  if [ "${SMOKE_KEEP:-0}" = 1 ]; then
    log "SMOKE_KEEP=1: stack left running. Remove with: ${SC[*]} down -v --remove-orphans"
  else
    log "tearing down $PROJECT"
    "${SC[@]}" down -v --remove-orphans --timeout 10 >/dev/null 2>&1 || warn "teardown of $PROJECT failed; run: ${SC[*]} down -v"
    rm -f "$SMOKE_ENV"
  fi
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

log "validating compose config ($ENV_FILE)"
"${SC[@]}" config -q

log "building images for $PROJECT"
"${SC[@]}" build

log "initialising Garage (deploy/storage-init.sh)"
STORAGE_INIT_PROJECT="$PROJECT" DEPLOY_ENV_FILE="$SMOKE_ENV" bash deploy/storage-init.sh

log "starting the database and applying the migrations"
"${SC[@]}" up -d --wait --wait-timeout "$WAIT" db
"${SC[@]}" run --rm --no-deps api node dist/migrate.js
expected="$(grep -c '"tag"' apps/api/drizzle/meta/_journal.json)"
applied="$("${SC[@]}" exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "select count(*) from public.__drizzle_migrations"' | tr -d '[:space:]')"
[ "$applied" = "$expected" ] || die "migrations: $applied of $expected journal entries recorded"
log "migrations applied: $applied of $expected"

# The demo data gives the upload check a user and entries. The seed refuses production without DEMO_MODE=true, so
# that one throwaway container gets DEMO_MODE=true and a fresh SEED_USER_PASSWORD from this shell (the shell wins over
# the env file in compose interpolation). Neither file sets DEMO_MODE=true and the long-running api never sees either
# variable: `up` below runs without them, and GET /config must answer demoMode false.
log "seeding the demo data into the throwaway database (one-off container)"
SEED_PW="$(rand_hex)"
DEMO_MODE=true SEED_USER_PASSWORD="$SEED_PW" "${SC[@]}" run --rm --no-deps api node dist/seed.js

log "starting $PROJECT on 127.0.0.1:$SMOKE_HTTP_PORT"
"${SC[@]}" up -d --wait --wait-timeout "$WAIT"

log "storage round trip through the s3 driver (storage-check)"
"${SC[@]}" exec -T api node dist/cli/storage-check.js

log "running smoke checks"
SMOKE_RETRIES="${SMOKE_RETRIES:-20}" SMOKE_EXPECT_STORAGE=ok SMOKE_WEB_PATHS="/healthz /signin" bash deploy/smoke.sh \
  "http://api.localhost:$SMOKE_HTTP_PORT" "http://web.localhost:$SMOKE_HTTP_PORT"
config="$(curl -sS -m 10 "http://api.localhost:$SMOKE_HTTP_PORT/config" | tr -d ' \t\r\n')"
case "$config" in *'"demoMode":false'*) log "the running api reports demoMode false" ;; *) die "GET /config does not report demoMode false" ;; esac

log "upload through Caddy with STORAGE_DRIVER unset and S3_ENDPOINT set (deploy/smoke-upload.mjs)"
origin="$(envget CORS_ORIGINS "$SMOKE_ENV")"; origin="${origin%%,*}"
# The seeded admin of SPEC §9 (fictional .example domain).
SMOKE_ORIGIN="${origin:-https://$(envget WEB_DOMAIN "$SMOKE_ENV")}" SMOKE_EMAIL="maria@theodoridou-law.example" \
  SMOKE_PASSWORD="$SEED_PW" node deploy/smoke-upload.mjs

log "checking that no probe token reaches Caddy's logs (access and error loggers, stdout and stderr)"
API="http://api.localhost:$SMOKE_HTTP_PORT"
probe() { printf 'probe%s' "$(rand_hex | cut -c1-24)"; }
P_UP="$(probe)"; P_UP_ABS="$(probe)"; P_REF="$(probe)"; P_DOWN="$(probe)"; P_DOWN_ABS="$(probe)"; P_DOWN_REF="$(probe)"
curl -s -o /dev/null -m 10 "$API/ical/$P_UP/nomodesk.ics?probe=$P_UP" || true
curl -s -o /dev/null -m 10 --request-target "$API/ical/$P_UP_ABS/nomodesk.ics" "$API/" || true
curl -s -o /dev/null -m 10 -H "Referer: http://web.localhost/reset-password?token=$P_REF" \
  "http://web.localhost:$SMOKE_HTTP_PORT/healthz" || true
log "stopping the api: Caddy answers 502 and logs through its error logger"
"${SC[@]}" stop api
code="$(curl -s -o /dev/null -m 10 -w '%{http_code}' -H "Referer: http://web.localhost/x?token=$P_DOWN_REF" \
  "$API/ical/$P_DOWN/nomodesk.ics" || true)"
[ "$code" = 502 ] || die "with the api stopped, the /ical/ probe answered HTTP $code, expected 502"
curl -s -o /dev/null -m 10 --request-target "$API/ical/$P_DOWN_ABS/nomodesk.ics" "$API/" || true
log "starting the api again"
"${SC[@]}" up -d --wait --wait-timeout "$WAIT" api
seen=0
for _ in 1 2 3 4 5 6 7 8 9 10; do
  caddy_log="$("${SC[@]}" logs --no-color caddy 2>&1 || true)"
  case "$caddy_log" in *"http.log.error"*"/ical/REDACTED/"*|*"/ical/REDACTED/"*"http.log.error"*) seen=1; break ;; esac
  sleep 1
done
for p in "$P_UP" "$P_UP_ABS" "$P_REF" "$P_DOWN" "$P_DOWN_ABS" "$P_DOWN_REF"; do
  case "$caddy_log" in *"$p"*) die "a probe token reached Caddy's logs (see the filters in docker/Caddyfile)" ;; esac
done
[ "$seen" = 1 ] || die "Caddy's logs show no error-logger entry or no /ical/REDACTED/ line for the probes (filters active?)"
log "no probe token in Caddy's logs"
SMOKE_RETRIES="${SMOKE_RETRIES:-20}" SMOKE_EXPECT_STORAGE=ok bash deploy/smoke.sh "$API" "http://web.localhost:$SMOKE_HTTP_PORT"
log "prod smoke passed"
