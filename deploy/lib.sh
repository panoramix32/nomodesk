#!/usr/bin/env bash
# Shared helpers for deploy/*.sh (sourced, not executed). Works with bash 4+ on Linux and Git Bash on Windows.
# deploy/.env is parsed as data (never `source`d), so secrets with shell metacharacters cannot execute.

# Git Bash: stop MSYS from rewriting container paths such as /var/lib/garage in docker arguments.
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*'

log() { printf '[%s] %s\n' "$(date -u +%H:%M:%S)" "$*"; }
warn() { printf '[%s] WARN: %s\n' "$(date -u +%H:%M:%S)" "$*" >&2; }
die() { printf '[%s] ERROR: %s\n' "$(date -u +%H:%M:%S)" "$1" >&2; exit "${2:-1}"; }

# envget KEY [FILE] -> last value of KEY in an env file, surrounding quotes removed, CR stripped. Empty if absent.
envget() {
  local key="$1" file="${2:-${ENV_FILE:-deploy/.env}}" line val=""
  [ -f "$file" ] || { printf ''; return 0; }
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line%$'\r'}"
    case "$line" in "$key="*) val="${line#"$key="}" ;; esac
  done < "$file"
  case "$val" in \"*\") val="${val#\"}"; val="${val%\"}" ;; \'*\') val="${val#\'}"; val="${val%\'}" ;; esac
  printf '%s' "$val"
}

# cfg KEY DEFAULT -> environment variable if set, else value from the env file, else DEFAULT.
cfg() {
  local key="$1" def="${2:-}" v
  if [ -n "${!key+x}" ]; then printf '%s' "${!key}"; return 0; fi
  v="$(envget "$key")"
  printf '%s' "${v:-$def}"
}

# envset KEY VALUE [FILE] -> replace (or append) KEY=VALUE atomically, preserving every other line and the mode.
envset() {
  local key="$1" value="$2" file="${3:-${ENV_FILE:-deploy/.env}}" tmp line found=0
  tmp="$(mktemp "${file}.tmp.XXXXXX")"
  if [ -f "$file" ]; then
    while IFS= read -r line || [ -n "$line" ]; do
      line="${line%$'\r'}"
      case "$line" in "$key="*) printf '%s=%s\n' "$key" "$value"; found=1 ;; *) printf '%s\n' "$line" ;; esac
    done < "$file" > "$tmp"
    chmod --reference="$file" "$tmp" 2>/dev/null || chmod 600 "$tmp"
  fi
  [ "$found" = 1 ] || printf '%s=%s\n' "$key" "$value" >> "$tmp"
  mv -f "$tmp" "$file"
}

# compose ARGS... -> docker compose against the prod stack with the env file.
# SEC-12: warns for each host name that has an AAAA record. Version 0.1.0 publishes IPv4 only: with Docker's userland
# proxy every IPv6 client reaches Caddy, and so the api, from the bridge gateway, not from its own address (see
# docs/deploy.md, "Before you start"). Needs node (a documented prerequisite); a lookup error is not a finding.
warn_aaaa_records() {
  local name found
  command -v node >/dev/null || { warn "node not found: cannot check the DNS names for AAAA records"; return 0; }
  for name in "$@"; do
    [ -n "$name" ] || continue
    # One try, 2 s: a slow or broken resolver must not hold up the deploy (a lookup error prints nothing).
    found="$(node -e 'const r = new (require("node:dns").promises.Resolver)({ timeout: 2000, tries: 1 }); r.resolve6(process.argv[1]).then((a) => console.log(a.join(" ")), () => {})' "$name" 2>/dev/null || true)"
    if [ -n "$found" ]; then
      warn "$name has an AAAA record ($found). Remove it: IPv6 clients would reach the api as one shared address (docs/deploy.md, SEC-12)."
    fi
  done
}

compose() { docker compose --env-file "${ENV_FILE:-deploy/.env}" -f "${COMPOSE_FILE_PROD:-docker/compose.prod.yml}" "$@"; }

# service_running NAME -> 0 when the compose service has a running container.
service_running() { [ -n "$(compose ps --status running -q "$1" 2>/dev/null)" ]; }

# profile_enabled NAME -> 0 when COMPOSE_PROFILES (env or env file) contains NAME.
profile_enabled() { case ",$(cfg COMPOSE_PROFILES '' | tr -d ' ')," in *",$1,"*) return 0 ;; *) return 1 ;; esac; }
