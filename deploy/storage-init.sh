#!/usr/bin/env bash
# One-time (idempotent) setup of the Garage S3 storage service: assign the single-node layout, create the bucket,
# import the access key from deploy/.env and grant it read/write on the bucket. Safe to re-run.
#
# Usage: bash deploy/storage-init.sh          production stack (COMPOSE_PROFILES=storage in deploy/.env)
#        bash deploy/storage-init.sh --dev    local dev stack (docker/compose.dev.yml, fixed dev key)
#   STORAGE_CAPACITY (default 10G) is the capacity announced to Garage (data is limited by the disk, not this).
#   DEPLOY_ENV_FILE (default deploy/.env) and STORAGE_INIT_PROJECT (a compose project name) are used by
#   deploy/smoke-local.sh to initialise the Garage of its throwaway stack.
# Run it before the first deploy: with S3_ENDPOINT set the api uses the s3 driver and stays unhealthy until the bucket
# and key exist.
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck source=deploy/lib.sh
. deploy/lib.sh
ENV_FILE="${DEPLOY_ENV_FILE:-deploy/.env}"

if [ "${1:-}" = "--dev" ]; then
  SC=(docker compose -f docker/compose.dev.yml --profile storage)
  BUCKET=app; KEY_ID=GK000000000000000000000001; ENDPOINT=http://localhost:3900
  SECRET=0000000000000000000000000000000000000000000000000000000000000001
else
  [ -f "$ENV_FILE" ] || die "$ENV_FILE not found"
  profile_enabled storage || die "add COMPOSE_PROFILES=storage to $ENV_FILE first"
  SC=(docker compose --env-file "$ENV_FILE" -f "${COMPOSE_FILE_PROD:-docker/compose.prod.yml}")
  # deploy/smoke-local.sh initialises the Garage of its own throwaway project.
  if [ -n "${STORAGE_INIT_PROJECT:-}" ]; then SC+=(-p "$STORAGE_INIT_PROJECT"); fi
  ENDPOINT=http://storage:3900
  BUCKET="$(cfg S3_BUCKET app)"; KEY_ID="$(cfg S3_ACCESS_KEY_ID '')"; SECRET="$(cfg S3_SECRET_ACCESS_KEY '')"
  RPC="$(cfg GARAGE_RPC_SECRET '')"
  [ -n "$RPC" ] || die "GARAGE_RPC_SECRET is empty (openssl rand -hex 32)"
  # The all-zero values of deploy/.env.example are placeholders, never production secrets.
  if [[ "$RPC" =~ ^0+$ ]]; then die "GARAGE_RPC_SECRET is still the placeholder of deploy/.env.example (openssl rand -hex 32)"; fi
  if [[ "$SECRET" =~ ^0+$ ]]; then die "S3_SECRET_ACCESS_KEY is still the placeholder of deploy/.env.example (openssl rand -hex 32)"; fi
fi
[[ "$KEY_ID" =~ ^GK[0-9a-f]{24}$ ]] || die "S3_ACCESS_KEY_ID must be GK + 24 lowercase hex chars (echo \"GK\$(openssl rand -hex 12)\")"
[[ "$SECRET" =~ ^[0-9a-f]{64}$ ]] || die "S3_SECRET_ACCESS_KEY must be 64 lowercase hex chars (openssl rand -hex 32)"
[[ "$BUCKET" =~ ^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$ ]] || die "S3_BUCKET is not a valid bucket name"

g() { "${SC[@]}" exec -T storage /garage "$@"; }

"${SC[@]}" up -d --wait storage
if g status 2>/dev/null | grep -q 'NO ROLE ASSIGNED'; then
  node_id="$(g node id -q 2>/dev/null | tr -d '\r' | cut -d@ -f1)"
  [ -n "$node_id" ] || die "could not read the Garage node id"
  ver="$(g layout show 2>/dev/null | sed -n 's/.*[Cc]urrent cluster layout version: *\([0-9][0-9]*\).*/\1/p' | head -n 1)"
  log "assigning layout to node ${node_id:0:16}"
  g layout assign -z dc1 -c "${STORAGE_CAPACITY:-10G}" "$node_id" >/dev/null
  g layout apply --version "$(( ${ver:-0} + 1 ))" >/dev/null
else
  log "layout already assigned"
fi
if g bucket info "$BUCKET" >/dev/null 2>&1; then log "bucket $BUCKET exists"; else g bucket create "$BUCKET" >/dev/null; log "bucket $BUCKET created"; fi
if g key info "$KEY_ID" >/dev/null 2>&1; then log "key ${KEY_ID:0:8}… exists"; else g key import --yes -n app-key "$KEY_ID" "$SECRET" >/dev/null; log "key ${KEY_ID:0:8}… imported"; fi
g bucket allow --read --write --owner "$BUCKET" --key "$KEY_ID" >/dev/null
log "storage ready: bucket=$BUCKET endpoint=$ENDPOINT region=garage"
