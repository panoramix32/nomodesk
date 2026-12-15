#!/usr/bin/env bash
# Smoke test a running stack. Fails (exit 1) unless BOTH hold within the retry window:
#   API  GET <api>/health -> 2xx and JSON with "status":"ok" AND "db":"ok"
#   WEB  GET <web>/       -> 2xx or 3xx (connection errors report 000 and fail)
# Usage: bash deploy/smoke.sh [API_BASE_URL] [WEB_BASE_URL]
#   Defaults: $SMOKE_API_URL / $SMOKE_WEB_URL, else http://localhost:8080 and http://localhost:3000.
#   Tuning:   SMOKE_RETRIES (default 30), SMOKE_DELAY seconds between tries (default 2), SMOKE_TIMEOUT per request (10).
#   SMOKE_WEB_PATHS="/ /login" checks several web paths (each must be 2xx/3xx).
#   SMOKE_EXPECT_STORAGE=ok additionally requires "storage":"ok" in the health JSON (deploy/smoke-local.sh sets it).
#   SMOKE_JSON=grep forces the strict no-node JSON check (used automatically when node is missing).
set -euo pipefail

API="${1:-${SMOKE_API_URL:-http://localhost:8080}}"; API="${API%/}"
WEB="${2:-${SMOKE_WEB_URL:-http://localhost:3000}}"; WEB="${WEB%/}"
RETRIES="${SMOKE_RETRIES:-30}"; DELAY="${SMOKE_DELAY:-2}"; TIMEOUT="${SMOKE_TIMEOUT:-10}"
WEB_PATHS="${SMOKE_WEB_PATHS:-/}"

BODY="$(mktemp)"; trap 'rm -f "$BODY"' EXIT

# fetch URL -> prints the HTTP status (000 on connection failure); body in $BODY. Never fails the script by itself.
fetch() {
  # Body and status travel on stdout (no curl -o path: Windows curl may not understand MSYS /tmp paths).
  local out code body=""
  out="$(curl -sS -m "$TIMEOUT" -w '\n%{http_code}' "$1" 2>/dev/null)" || true
  code="${out##*$'\n'}"
  case "$out" in *$'\n'*) body="${out%$'\n'*}" ;; esac
  printf '%s' "$body" > "$BODY"
  case "$code" in [0-9][0-9][0-9]) printf '%s' "$code" ;; *) printf '000' ;; esac
}

# health_ok FILE -> 0 when the JSON has status=="ok" and db=="ok" (and storage==SMOKE_EXPECT_STORAGE when that is set).
health_ok() {
  if [ "${SMOKE_JSON:-auto}" != grep ] && command -v node >/dev/null 2>&1; then
    # JSON via stdin (not a path argument: Git Bash may hand node.exe an untranslated /tmp path).
    node -e '
      let j; try { j = JSON.parse(require("fs").readFileSync(0, "utf8")); } catch { process.exit(1); }
      const want = process.env.SMOKE_EXPECT_STORAGE || "";
      process.exit(j && j.status === "ok" && j.db === "ok" && (!want || j.storage === want) ? 0 : 1);' < "$1"
  else
    # Strict fallback without a JSON parser: whitespace-insensitive exact key/value matches.
    local flat; flat="$(tr -d ' \t\r\n' < "$1")"
    case "$flat" in "{"*"}") ;; *) return 1 ;; esac
    printf '%s' "$flat" | grep -Eq '[{,]"status":"ok"[,}]' && printf '%s' "$flat" | grep -Eq '[{,]"db":"ok"[,}]' \
      && { [ -z "${SMOKE_EXPECT_STORAGE:-}" ] || printf '%s' "$flat" | grep -Eq "[{,]\"storage\":\"${SMOKE_EXPECT_STORAGE}\"[,}]"; }
  fi
}

is_2xx_3xx() { case "$1" in 2[0-9][0-9]|3[0-9][0-9]) return 0 ;; *) return 1 ;; esac; }

check_api() {
  local code; code="$(fetch "$API/health")"
  if [ "${code:0:1}" = 2 ] && health_ok "$BODY"; then return 0; fi
  LAST_API="HTTP $code: $(head -c 300 "$BODY" 2>/dev/null | tr -d '\r\n')"
  return 1
}

check_web() {
  local p code
  for p in $WEB_PATHS; do
    code="$(fetch "$WEB$p")"
    if ! is_2xx_3xx "$code"; then LAST_WEB="$WEB$p -> HTTP $code"; return 1; fi
  done
  return 0
}

LAST_API=""; LAST_WEB=""; api_ok=0; web_ok=0
for ((i = 1; i <= RETRIES; i++)); do
  [ "$api_ok" = 1 ] || { check_api && api_ok=1; } || true
  [ "$web_ok" = 1 ] || { check_web && web_ok=1; } || true
  [ "$api_ok" = 1 ] && [ "$web_ok" = 1 ] && break
  [ "$i" -lt "$RETRIES" ] && sleep "$DELAY"
done

fail=0
if [ "$api_ok" = 1 ]; then echo "smoke: API ok  ($API/health)"; else echo "smoke: API FAILED ($API/health) after $RETRIES tries: $LAST_API" >&2; fail=1; fi
if [ "$web_ok" = 1 ]; then echo "smoke: WEB ok  ($WEB)"; else echo "smoke: WEB FAILED after $RETRIES tries: $LAST_WEB" >&2; fail=1; fi
[ "$fail" = 0 ] || exit 1
echo "smoke OK: $API $WEB"
