# Deploying and operating Nomodesk

This guide is for the person who runs the server. You do not need to have written the code.
It describes what the repository does today. Where something is manual, it says so.

## Status: demonstration only

Nomodesk is a demonstration system. It holds fictional data only.
It is not cleared for real client data. Do not enter real client data until every item of the
[pre-production checklist](pre-production-checklist.md) is closed, a signed data-processing agreement
([template](dpa-template.md), [subprocessors](subprocessors.md)) exists, and the hosting decision is made.

Two settings keep the two kinds of server apart:

- A production server has `DEMO_MODE=false` (the default in `docker/compose.prod.yml` and `deploy/.env.example`).
- A demonstration server has `DEMO_MODE=true`, set by an explicit line in its own `deploy/.env`.
  `DEMO_MODE=true` belongs on a demonstration server only. Never copy that line to a server that will hold real data.

With `DEMO_MODE=true` every signed-in page shows a notice that real client data must not be entered.
The seed command only runs on a server with `DEMO_MODE=true`.

## What runs

One Docker Compose project, `docker/compose.prod.yml`, on one VPS.

| Service   | What it is                                    | Notes                                                                |
| --------- | --------------------------------------------- | -------------------------------------------------------------------- |
| `caddy`   | TLS, security headers, request body limit     | Only service with published ports (80, 443). Fixed address `CADDY_IP` |
| `web`     | Next.js app                                   | Served on `WEB_DOMAIN`                                               |
| `api`     | Fastify API                                   | Served on `API_DOMAIN`. Runs migrations, seed and CLIs from `dist/`   |
| `db`      | Postgres 17                                   | Volume `dbdata`                                                      |
| `storage` | Garage, an S3-compatible object store         | Compose profile `storage`. Volumes `storage_meta`, `storage_data`     |

The database and the object store are not reachable from outside. Files leave only through the API.

## Before you start

- A VPS with Docker and Docker Compose v2.24 or later, and `git`, `curl`, `node` 18 or later (the scripts use it).
- Two DNS names that point at the VPS (A records only) before the first start. See "Domains and the same-site rule".
  **No AAAA record in version 0.1.0.** The Compose network is IPv4 only, so Docker's userland proxy hands every IPv6
  client to Caddy from the network's bridge gateway. Caddy and the api then see one shared address for all IPv6 users
  instead of each user's own. The api no longer gives that address a per-address sign-in budget (otherwise 30 wrong
  passwords from one IPv6 attacker would lock every IPv6 user out for 15 minutes), but the per-email limit of
  5 failed sign-ins in 15 minutes is still shared: one IPv6 attacker can block one named user for every IPv6 user.
  Over IPv4 each user keeps their own address. `deploy.sh` warns when either name has an AAAA record, and the api logs
  `auth.non-client-address` once per start when such a request arrives. IPv6 end to end (Docker `enable_ipv6`,
  userland proxy off, an IPv6 subnet next to `COMPOSE_SUBNET`) is not part of this release; see "Known gaps".
- A checkout of this repository on the VPS, at the release tag you deploy.
- Release images in the registry. The `release` workflow publishes `ghcr.io/<owner>/<repo>-api` and `-web`
  for every `vMAJOR.MINOR.PATCH` tag. For a private repository run `docker login ghcr.io` on the VPS
  with a token that has `read:packages`.
- Optional: `age` (encrypted backups) and `rclone` (offsite copy).

In the rest of this guide `dc` means the production Compose command. Define it in your shell once:

```bash
dc() { docker compose --env-file deploy/.env -f docker/compose.prod.yml "$@"; }
```

Run every command from the repository root.

## Domains and the same-site rule

Use two host names under one registrable domain, for example `app.example.gr` and `api.example.gr`.
This is the same-site rule. The browser loads the app from `WEB_DOMAIN` and calls `API_DOMAIN` with the
session cookie (`SameSite=Lax`, host-only, `Secure`). Under two unrelated domains the cookie is not sent
and nobody can sign in.

- `WEB_DOMAIN` and `API_DOMAIN` are bare host names (`app.example.gr`), no scheme.
- `PUBLIC_API_URL` is `https://` plus `API_DOMAIN`. It is built into the web image at release time
  (the `release` workflow reads the repository variable `PUBLIC_API_URL`). The web image and `deploy/.env` must agree.
- `CORS_ORIGINS` defaults to `https://` plus `WEB_DOMAIN`. Any state-changing request from another origin is refused.
- Caddy gets and renews the certificates itself (Let's Encrypt). The DNS records must be right before the first start.

## Configure `deploy/.env`

```bash
cp deploy/.env.example deploy/.env
chmod 600 deploy/.env
```

Never commit `deploy/.env`. Edit it with real values. Every secret in the example file is a placeholder.
Generate secrets with `openssl rand -hex 32`.

The api refuses to boot in production while `AUTH_SECRET` or `POSTGRES_PASSWORD` is a placeholder or too short,
and `deploy/storage-init.sh` refuses the all-zero Garage values. Fix the value; there is no bypass switch.

| Variable | What to set |
| --- | --- |
| `APP_SLUG`, `REGISTRY` | Image names are `${REGISTRY}/${APP_SLUG}-api` and `-web`. `APP_SLUG` must equal the GitHub repository name. Lowercase. |
| `APP_VERSION` | Written by `deploy/deploy.sh`. Do not edit it by hand. |
| `COMPOSE_PROFILES` | `storage` to run Garage. See "Storage profile". |
| `WEB_DOMAIN`, `API_DOMAIN`, `PUBLIC_API_URL`, `CORS_ORIGINS` | See "Domains and the same-site rule". |
| `MAX_BODY_SIZE` | Request body limit at the edge, for Caddy and the api. Default `25MB` (decimal megabytes). Caddy enforces it; the api reads it for one check at boot. Not set without a proxy (development, tests). See "Upload size check". |
| `COMPOSE_SUBNET`, `COMPOSE_IP_RANGE`, `CADDY_IP` | The Docker network and Caddy's fixed address. Change all three together, and only if the subnet collides with another network on the host. |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Database. The api receives them as `PGUSER`, `PGPASSWORD`, `PGDATABASE`. Any password characters work. |
| `AUTH_SECRET` | Session signing, at least 32 characters. |
| `LOG_LEVEL` | `fatal`, `error`, `warn`, `info`, `debug` or `trace`. |
| `AUDIT_RETENTION_MONTHS` | Months an audit row is kept. Empty means 24. |
| `SMTP_URL`, `MAIL_FROM` | Mail. Optional. Empty `SMTP_URL` means mail is off. Percent-encode special characters in the URL (`@` becomes `%40`). |
| `STORAGE_DRIVER` | Empty means `s3` when `S3_ENDPOINT` is set, otherwise `off`. `off` always wins. `fs` is refused in production. |
| `STORAGE_QUOTA_BYTES`, `UPLOAD_MAX_BYTES` | Per practice (empty means 5 GiB) and per file (empty means 20 MiB). |
| `GARAGE_RPC_SECRET`, `GARAGE_ADMIN_TOKEN` | Garage secrets. `GARAGE_RPC_SECRET` is generated with `openssl rand -hex 32`. |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE` | Object store. Keep the example endpoint `http://storage:3900`, region `garage` and path style `true`. The key id is `GK` plus 24 hex characters. The secret is 64 hex characters. |
| `DEMO_MODE` | `false`, except on a demonstration server. |
| `BACKUP_KEEP`, `RCLONE_REMOTE`, `BACKUP_REQUIRE_OFFSITE`, `AGE_RECIPIENT`, `BACKUP_ALLOW_PLAINTEXT_OFFSITE` | Read by `deploy/backup.sh`. See "Backup and restore". |

Compose sets these for the api itself and they are not in `deploy/.env`: `NODE_ENV=production`, `HOST=0.0.0.0`,
`PORT=8080`, `PGHOST=db`, `PGPORT=5432`, `PUBLIC_WEB_URL`, `PUBLIC_API_URL`, and `TRUST_PROXY` (set to `CADDY_IP`).

`SEED_USER_PASSWORD` is also passed to the api, but only for the one seed run. Keep it out of `deploy/.env`.

`FIXED_NOW` is for tests. The api refuses to boot with it set in production.

Check the file before you use it:

```bash
dc config --quiet && echo ok
```

## Storage profile

Attachments need the `storage` profile. It starts Garage, the S3-compatible store.
Set `COMPOSE_PROFILES=storage` in `deploy/.env` (the example file already does).

Create the Garage layout, the bucket and the access key once, before the first deploy:

```bash
bash deploy/storage-init.sh
```

The script is safe to run again. It reads the S3 values from `deploy/.env`.

With `S3_ENDPOINT` set, the api uses the S3 driver. It refuses to boot, and its health check stays red,
until the bucket and the key exist. That is why the script runs first.

To run without uploads instead, remove `storage` from `COMPOSE_PROFILES` and set `STORAGE_DRIVER=off`.
Uploads then answer 503 and `/health` reports `"storage":"off"`.

Check the store at any time:

```bash
dc exec -T api node dist/cli/storage-check.js
```

It writes one 1 MiB object, reads it back, compares the bytes, deletes it and checks it is gone.
Exit code 0 means every step passed. It names steps and sizes only, never keys or credentials.

## First deploy

1. Fill in `deploy/.env` (above) and point DNS at the VPS.
2. Run `bash deploy/storage-init.sh` (with the `storage` profile).
3. Deploy the release tag:

   ```bash
   bash deploy/deploy.sh v1.0.0
   ```

   Use your real tag. The script validates the tag, takes a backup (skipped when the database is not running yet,
   as on the first deploy), pulls the images, starts the database, runs the migrations, starts everything,
   waits for the health checks and smoke-tests through Caddy and HTTPS. If a step fails it restores the previous images.
   A GitHub Actions workflow, `deploy`, runs the same script over SSH. It is started by hand.

4. Check:

   ```bash
   curl -s https://API_DOMAIN/health
   ```

   Expect `"status":"ok"`, `"db":"ok"` and, with the storage profile, `"storage":"ok"`. Use your own `API_DOMAIN`.

5. Create the practice and its first administrator. A new server has no practice and no users, and the seed is for
   demonstration servers only. On a server with `DEMO_MODE=false`, run once:

   ```bash
   read -rs PW && printf '%s\n' "$PW" | dc run --rm -T api node dist/cli/create-admin.js --practice "<office name>" --name "<full name>" --email <address>; unset PW
   ```

   Put the office name, the administrator's full name and e-mail address in place of the placeholders.
   The password is read from standard input: here the first line of what `printf` pipes in. Without `-T` and without
   the pipe, the command asks for it on the terminal and does not echo it. It is never an option, never printed and never logged.
   It must have 12 to 128 characters.

   In one transaction the command creates the practice (time zone `Europe/Athens`), a login with that password, the
   administrator (an active user with the admin flag) and one audit row. It prints one line that names the address and the practice.
   It works the same with `DEMO_MODE` true or false and does not read it.
   It refuses, and changes nothing, on a database that already holds a practice or any person: it is the command for the
   first minute of a server, not a second way to make administrators. Further users come through the administrator's
   invitation in the app (see "Users and passwords").

   Exit codes: 0 created · 1 password refused or another failure (nothing created) · 3 a practice or a person exists · 64 usage
   error (an unknown, missing, duplicate or invalid option, a positional argument, a bad `--password-fd`, or a password given on the
   command line; nothing is read and nothing is opened).

   A new practice starts with no categories and no templates. After the first sign-in, the first screen and Νέος φάκελος
   say so and point the administrator to Ευρετήριο › Κατηγορίες, where the categories and templates are added.
   Whether a real office should start from the reference taxonomy of the demo instead is an open product decision.

6. Sign in at `https://WEB_DOMAIN` with that address and password (your own `WEB_DOMAIN`).

## Demonstration server and seed data

Only on a demonstration server, with fictional data:

1. Put `DEMO_MODE=true` in that server's `deploy/.env`.
2. Apply it: `dc up -d api` (or deploy again).
3. Load the demo practice. The password of the six demo users is read from your shell, not from a file:

   ```bash
   read -rs SEED_USER_PASSWORD && export SEED_USER_PASSWORD
   dc run --rm api node dist/seed.js
   unset SEED_USER_PASSWORD
   ```

   Use at least 12 characters (at most 128). The seed refuses to run without the password. In production it also refuses
   to run unless `DEMO_MODE=true`. It refuses when the practice already holds clients or people (rows in `people`).

4. To start again from the demo data: `dc run --rm api node dist/seed.js --reset` (with the password set in the shell).
   `--reset` needs `DEMO_MODE=true` and a data check: every login, person and client email must be on a
   reserved fictional domain (`.example` or `.test`) and the practice name must be the demo name.
   Otherwise it exits non-zero and deletes nothing.

Seed dates are relative to the day of seeding, so Σήμερα shows the same picture whenever you seed.

## Users and passwords

Mail is optional. With `SMTP_URL` empty, an administrator can still invite a user in the app. The user is created,
but no mail is sent. The screen says so, and the operator sets the first password:

```bash
dc run --rm api node dist/cli/set-password.js person@example.test
```

The command asks for the new password on the terminal and does not echo it. To pipe it instead, add `-T` and
read it from standard input, first line only:

```bash
read -rs NEWPASS && printf '%s\n' "$NEWPASS" | dc run --rm -T api node dist/cli/set-password.js person@example.test; unset NEWPASS
```

The password must have 12 to 128 characters. It is never taken from the command line, printed or logged.
The command revokes the user's other sessions. Exit codes: 0 set, 1 refused or failed, 2 no login with that email, 64 usage.

Users exist through three paths only: `create-admin` for the first administrator of an empty server (see "First deploy"),
the seed on a demonstration server, and an administrator's invitation in the app. Sign-up is closed.

## Updating

```bash
git fetch --tags && git checkout v1.0.1
bash deploy/deploy.sh v1.0.1
```

Use your real tags. The script takes a `pre-<version>` backup first. If the new containers are not healthy or the smoke
test fails, it puts the previous `APP_VERSION` back and restarts the previous images.

A rollback restores images, not the database. Migrations are forward-only and each one must work with the previous version.
To return to an older schema, restore a backup (see "Backup and restore").
If no previous release is recorded (a first deploy that failed), the script says so and the stack needs manual attention:
`dc logs --tail 200`.

### Migration 0001 can refuse to run

Migration `apps/api/drizzle/0001_links_order_chain_matter.sql` adds the order of event links and ties each step to
the matter of its chain. Before it adds the constraint it checks the data. If a step (a row of `actions`)
belongs to a chain of another matter, the migration stops.

What you see:

- `deploy.sh` prints that the migrations failed, then says it is rolling back to the previous release.
- The migration prints this line:

  ```text
  migration failed: 0001_links_order_chain_matter, statement 1 of 9, SQLSTATE 23503
  ```

  It follows with one JSON line. In it, the cause names constraint `actions_chain_matter_fk` and table `actions`.
  The migration file raises a message with the number of offending steps, but the safe error output drops it.
  The count is not shown and no ids are shown. The query below gives them.
- Nothing changed. The migration runs in one transaction, so the schema and all rows are as before.
  The previous images serve again. The office keeps working on the old version.

What to do:

1. Take a backup: `bash deploy/backup.sh pre-fix-0001`.
2. List the steps. Open `psql` in the database container:

   ```bash
   dc exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
   ```

   ```sql
   select a.id, a.matter_id, c.matter_id as chain_matter_id
     from actions a join chains c on c.id = a.chain_id
    where a.matter_id <> c.matter_id;
   ```

3. Decide for each step. The migration repairs nothing itself. Either move the step to the matter of its chain:

   ```sql
   update actions set matter_id = '<chain_matter_id>' where id = '<id>';
   ```

   or detach it, which makes it a standalone step:

   ```sql
   update actions set chain_id = null, position = null where id = '<id>';
   ```

4. Run the deploy again: `bash deploy/deploy.sh v1.0.1` (your tag).

The handlers of the app are written not to produce such rows. The check exists because only a manual change could.

### Existing deployment: recreate the Docker network once

The Compose network now has a fixed subnet and address range, and Caddy has a fixed address, `CADDY_IP`.
The api trusts `X-Forwarded-For` from that one address only (`TRUST_PROXY`). Compose does not change the subnet of a
network that already exists, so a deployment created before this change must recreate its network once.
Without this step, expect the update to stop when Compose starts the stack.

This takes the whole application offline, from `dc down` until the new version passes its health checks.
Pulling the images first keeps that to the time of the migrations and the container starts: expect a few minutes,
more if a migration is slow. Data stays: named volumes (`dbdata`, `storage_*`, `caddy_*`) are kept, so there is no new database, no new files and
no new certificates.

```bash
# 1. Backup first, while the old stack still runs. deploy.sh skips its own backup when the database is down.
bash deploy/backup.sh pre-network

# 2. Check out the new release and add the three network variables to deploy/.env (values from
#    deploy/.env.example), after checking they do not collide with another Docker network on this host:
git fetch --tags && git checkout v1.0.1
docker network inspect $(docker network ls -q) --format '{{.Name}} {{range .IPAM.Config}}{{.Subnet}} {{end}}'

# 3. Pull the new images while the old stack still serves (the offline time then excludes the download):
APP_VERSION=v1.0.1 dc pull

# 4. Stop the stack and remove its containers and network. Never add -v: it deletes the volumes.
dc down

# 5. Start the new version. Compose creates the network with the fixed subnet.
bash deploy/deploy.sh v1.0.1
```

Use your real tag. Check with `curl -s https://API_DOMAIN/health` afterwards.
If the default subnet `172.31.250.0/24` is taken on your host, change `COMPOSE_SUBNET`, `COMPOSE_IP_RANGE` and `CADDY_IP`
together: `CADDY_IP` must lie inside the subnet and below the range.
A new server needs none of this: its network is created with the fixed range on the first start.

## Upload size check

Two limits must fit together:

- `MAX_BODY_SIZE` is Caddy's request body limit. Default `25MB`. In this notation `MB` is 1 000 000 bytes and `MiB` is 1 048 576.
- `UPLOAD_MAX_BYTES` is the largest file the api accepts. Default 20 MiB (20 971 520 bytes).

Compose gives `MAX_BODY_SIZE` to Caddy and to the api. At boot the api refuses to start when `UPLOAD_MAX_BYTES` plus
64 KiB of multipart framing is larger than `MAX_BODY_SIZE`. The error names `UPLOAD_MAX_BYTES`.
If you see it, lower `UPLOAD_MAX_BYTES` or raise `MAX_BODY_SIZE`, then run `dc up -d`.
Without this check a file the api accepts would be cut off by Caddy.

## Logs and calendar-feed tokens

Logs are in Docker's json-file driver: 10 MB per file, 5 files per container. Read them with `dc logs`.

A calendar feed URL (`/ical/<token>/nomodesk.ics`) is a credential. Reset and invitation links carry tokens in the query string.
Caddy redacts them in both of its logs, the access log (stdout) and the default logger (stderr, which holds handler errors
such as a 502 while the api restarts):

- the segment after `/ical/` is logged as `REDACTED`, in origin form and in absolute form;
- every query string is logged as `?REDACTED`;
- the `Referer`, `Cookie`, `Authorization` and `Proxy-Authorization` request headers and the `Set-Cookie` response header
  are removed, and the `Location` response header loses its query string.

The api serves the calendar feed on its canonical path only: `/ical/<token>/nomodesk.ics` exactly as the client sent it,
with the literal `ical` and `nomodesk.ics`, single slashes and no `%` in the token. A query string after it is allowed.
Every other spelling answers 404, exactly like an unknown token: a percent-encoded letter (`/%69cal/<token>/nomodesk.ics`,
`nomodesk%2Eics`), a percent-encoded character in the token, a changed case, a doubled or trailing slash.
The spellings that reach the feed's handler also count against the 30 unknown-token requests per hour of that address.
So every spelling the api serves is one that Caddy's filter redacts.

A holder who sends the token in a spelling that is not served still writes it to the Caddy log once, because the filter
does not recognise that spelling, and gets nothing for it. If you find a feed token in a Caddy log, ask its owner to
replace it with "Νέος σύνδεσμος" or remove it with "Κατάργηση" on the calendar page. The old URL then answers 404 at once.
The production smoke run checks both halves on the real stack (see "Checks before a release").

The api's own logs carry the route pattern, not the URL, and no request bodies.

## Backup and restore

What the repository provides, and what stays manual.

**Backup** (`deploy/backup.sh`, script):

```bash
bash deploy/backup.sh manual
```

It dumps Postgres, checks the dump, and with the `storage` profile also archives the Garage volumes. Files go to
`deploy/backups/` as `<slug>-<time>-<label>.sql.gz` and `.storage.tar.gz` (the two of one run share the time).
It keeps the newest `BACKUP_KEEP` of each kind (default 14).

- `AGE_RECIPIENT` (a public key) encrypts the files with `age` before they are kept. Store the private identity offline.
- `RCLONE_REMOTE` copies the files offsite with `rclone`. You configure the remote yourself (`rclone config`): manual.
  **An offsite copy must be encrypted** (SPEC §11.4 item 4): with `RCLONE_REMOTE` set and `AGE_RECIPIENT` empty the
  script still keeps the local backup, but refuses the offsite copy, writes `OFFSITE COPY REFUSED` and exits with code 3.
  Set `AGE_RECIPIENT` to fix it. The refusal is visible only in that output and exit code: `deploy.sh` prints
  "offsite copy REFUSED" and goes on, and the nightly cron line of `--print-cron` appends all output to
  `deploy/backups/backup.log`, so **nothing is mailed and nobody is alerted by default**. Check that log
  (`grep -n "REFUSED\|FAILED\|ERROR" deploy/backups/backup.log`), or alert on a non-zero exit by ending the installed cron
  line with `|| <your alert command>` (for example a curl to your monitoring service).
- `BACKUP_ALLOW_PLAINTEXT_OFFSITE=1` overrides that refusal and copies unencrypted dumps and attachment archives to the
  remote, with a warning on every run. It exists for throwaway test buckets only; never set it on a server with real
  client data. Default `0`; any value other than `0` or `1` is an error.
- `BACKUP_REQUIRE_OFFSITE=1` makes a backup without a successful offsite copy a failure (exit code 3). Recommended for real data.

Scheduling is manual. `bash deploy/backup.sh --print-cron` prints the crontab lines; you install them with `crontab -e`.
Nothing creates the cron job for you.

**Restore** (`deploy/restore.sh`, script, destructive):

```bash
bash deploy/restore.sh deploy/backups/<file>.sql.gz --yes
bash deploy/restore.sh --storage deploy/backups/<file>.storage.tar.gz --yes
```

Without `--yes` it only prints what it would do. The database restore takes a `pre-restore` safety backup, stops `api` and `web`,
restores in one transaction (a failure leaves the database unchanged) and starts them again. The storage restore replaces
the Garage volumes with the archive. Encrypted files need `AGE_IDENTITY=<path to the identity file>`.
Restore the database and the storage archive of the same run together.

**Verify a restore.**

- Script, database only: `bash deploy/restore-drill.sh` restores the newest backup (or the file you name) into a throwaway
  Postgres container. It does not touch production. It reports the time, the number of tables, the migrations recorded and the
  largest tables with estimated row counts. Exit code 0 means the dump restores.
  For exact checks, give `DRILL_SQL=<file>` with statements that each return `t`, for example `select count(*) > 0 from clients`.
- Manual, storage: the drill does not cover the storage archive. After a storage restore, open a matter in the app,
  download one attachment and compare it with the original. `storage-check` proves the store works; it does not prove old files survived.
- Manual, whole system: after a restore, check `GET /health`, sign in, open a matter and read its timeline.

The drill is a script, not an accepted test: the restore drill with its targets (RPO 24 hours, RTO 2 hours) is deferred.
Nothing measures the targets. It is required before real client data (checklist item 4).
The drill is scheduled weekly by the cron lines of `--print-cron`, but only if you install them.

A demonstration server holds fictional data. If you lose it, seed again.

## Checks before a release

`bash deploy/smoke-local.sh` builds the production images, boots the production stack with the `storage` profile on throwaway
random secrets (it never uses your `deploy/.env`), initialises Garage, applies the migrations, runs `create-admin` in
production mode on a second, empty database (and checks that a second run exits with 3), seeds the demo data,
runs `storage-check`, does a real upload through Caddy, and checks that no probe token reaches Caddy's output.
It then creates a real calendar feed, fetches it through Caddy on its canonical path (200), checks that Caddy logged
that request as `/ical/REDACTED/` and holds the token nowhere, requests the same token as `/%69cal/<token>/nomodesk.ics`
(404 expected) and checks that the api's logs hold the token nowhere. It never prints the token.
It tears the stack down at the end and exits non-zero on any failure. It needs Docker. The `prod` job of CI runs it on every push.
Checklist item 12 asks the operator to run it once on the release commit and keep the output.

## Known gaps

- A new practice made by `create-admin` starts without categories and templates. The administrator adds them in
  Ευρετήριο › Κατηγορίες. Whether a real office should start from the reference taxonomy of the demo is an open product decision.
- The client export is one ZIP file held in the browser's memory. It works up to about 500 MB on a desktop browser;
  a larger export can fail in the browser. To be closed before real client data.
- The access log of a database that ran a build from before 16 December 2026 (waves 2 and 3 of the build) holds false
  `today` read rows: the matter page and Νέος φάκελος read their date that way until then. A fresh database
  (checklist item 11) has none.
- A failed removal of an uploaded file can leave an orphaned object in Garage. Nothing sweeps orphans in version 1.
- The restore drill covers the database only. See "Backup and restore".
- IPv6 is not published (no AAAA record, see "Before you start"). IPv6 users would reach the api as one shared
  address. If an AAAA record is published anyway, against this rule: one IPv6 attacker can block one named user for
  every IPv6 user (5 failed sign-ins), and failed sign-ins from that shared address are bounded only by the hash
  gate's throughput (at most 4 password checks at a time), so the audit log can grow by one `login_failed` row per
  attempt at that rate. To be closed by an IPv6-enabled Compose network, proven on a real VPS, before an AAAA record
  is added.
- No error tracker and no analytics. Errors are in the logs, with a request id that the app shows to the user.
