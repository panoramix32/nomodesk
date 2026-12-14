#!/usr/bin/env bash
# Build and boot the PRODUCTION compose stack locally (or in CI), smoke-test it, always tear it down.
# Proves: both Dockerfiles build from a clean checkout, the containers become healthy, Caddy routes to web and api,
# and /health reports the database as ok. Used by CI (job "prod") and the gate's release level.
#
# Usage: bash deploy/smoke-local.sh
#   SMOKE_ENV_FILE   env file for interpolation (default deploy/.env.example; never your real deploy/.env). Every
#                    *SECRET*/*PASSWORD*/*TOKEN* key gets a fresh random value in a throwaway copy: the api refuses
#                    placeholder secrets in production, and a smoke run must need neither a bypass flag nor a real secret.
#   SMOKE_HTTP_PORT  host port for Caddy on 127.0.0.1 (default: a free port)
#   SMOKE_KEEP=1     leave the stack running for debugging (prints the down command)
#   SMOKE_WAIT_TIMEOUT seconds for `up --wait` (default 300)
# Requirements: docker with compose v2.24+; curl; node (optional, for port picking and JSON checks).
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck source=deploy/lib.sh
. deploy/lib.sh

ENV_FILE="${SMOKE_ENV_FILE:-deploy/.env.example}"
[ -f "$ENV_FILE" ] || die "env file $ENV_FILE not found"
[ -f docker/compose.smoke.yml ] || die "docker/compose.smoke.yml missing"
command -v docker >/dev/null || die "docker not installed"
docker info >/dev/null 2>&1 || die "docker daemon not reachable"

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
  else
    printf '%s\n' "$line"
  fi
done < "$ENV_FILE" > "$SMOKE_ENV"

PROJECT="forge-smoke-$$"
export SMOKE_HTTP_PORT="${SMOKE_HTTP_PORT:-$(free_port | tr -d '\r')}"
SC=(docker compose -p "$PROJECT" --env-file "$SMOKE_ENV" -f docker/compose.prod.yml -f docker/compose.smoke.yml)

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

log "building images and starting $PROJECT on 127.0.0.1:$SMOKE_HTTP_PORT"
"${SC[@]}" up -d --build --wait --wait-timeout "${SMOKE_WAIT_TIMEOUT:-300}"

log "running smoke checks"
SMOKE_RETRIES="${SMOKE_RETRIES:-20}" bash deploy/smoke.sh \
  "http://api.localhost:$SMOKE_HTTP_PORT" "http://web.localhost:$SMOKE_HTTP_PORT"
log "prod smoke passed"
