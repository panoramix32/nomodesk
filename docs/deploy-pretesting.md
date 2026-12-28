# Pretesting on a host with an existing Traefik proxy

This guide is for the person who runs a pretesting server. Read [deploy.md](deploy.md) first; this page only covers
what is different.

Use it when the host already runs a Traefik v3 proxy that owns ports 80 and 443, for example the one of Coolify.
The production stack cannot run there, because its Caddy needs the same ports. `docker/compose.pretesting.yml` is the
same stack without Caddy:

- it publishes no ports; the existing proxy finds `web` and `api` through their labels;
- it uses one domain: `https://nomodesk.example.org/` is the app and `https://nomodesk.example.org/api` is the api
  (the proxy removes `/api` before the request reaches the api);
- its images are built on the server, not pulled from a registry.

**Demonstration data only.** A pretesting server is not cleared for real client data. Every item of the
[pre-production checklist](pre-production-checklist.md) stays open here.

## Before you start

- Docker with Docker Compose v2.24 or later, `git`, `curl`, and `node` 18 or later.
- A checkout of this repository on the server, at the commit you want to test.
- One DNS name that points at the server, A record only (no AAAA record, see [deploy.md](deploy.md)).
- On the proxy side, with exactly these names:
  - a Docker network `coolify` that the proxy is connected to (`docker network inspect coolify`);
  - entrypoints `http` (port 80) and `https` (port 443);
  - a certificate resolver `letsencrypt`;
  - the Docker provider on, and the access log off (see "Limits").

Run every command from the repository root. In this guide `dc` means:

```bash
dc() { docker compose --env-file deploy/.env -f docker/compose.pretesting.yml "$@"; }
```

## Configure `deploy/.env`

Create the file on the server. Generate its secrets there, and never commit it or copy it from another server.

```bash
cp deploy/.env.example deploy/.env
chmod 600 deploy/.env
```

Fill it in as [deploy.md](deploy.md) describes, except for these variables:

| Variable | What to set |
| --- | --- |
| `WEB_DOMAIN` | The one host name, without scheme: `nomodesk.example.org`. |
| `PUBLIC_API_URL` | `https://nomodesk.example.org/api`, with the `/api` path and no slash at the end. It is built into the web image: after a change, build again. |
| `CORS_ORIGINS` | `https://nomodesk.example.org`. The origin only, without `/api`. |
| `TRUST_PROXY`, `PROXY_NETWORK` | Not in the example file; add both. The address range of the proxy's network. See "Trusted proxy". |
| `S3_ENDPOINT` | `http://nomodesk-storage:3900`. Do not keep `http://storage:3900` from the example file: on the shared network the name `storage` can belong to another project. |
| `DEMO_MODE` | `true`, because the server holds demonstration data. |

`API_DOMAIN`, `REGISTRY`, `COMPOSE_SUBNET`, `COMPOSE_IP_RANGE` and `CADDY_IP` are not used here.
`MAX_BODY_SIZE` is not read from the file either: it is fixed at 25 MB in the Compose file, next to the proxy's limit.

Check the file:

```bash
dc config --quiet && echo ok
```

### Trusted proxy

The api believes the client address in `X-Forwarded-For` only when the request comes from an address in `TRUST_PROXY`.
The proxy has no fixed address, so set both variables to the range of its network. This prints the range:

```bash
docker network inspect coolify --format '{{range .IPAM.Config}}{{.Subnet}} {{end}}'
```

If it prints more than one range, separate them with commas.

The consequence: **every container on that shared network is trusted to state the client address**, not only the proxy.
The containers of the other projects on the network can reach the api directly and send a made-up address, which defeats the
per-address sign-in limits and puts false addresses in the logs. Because the limit of failed sign-ins per email is counted
per email and address, a container on that network can also keep guessing one person's password past that limit. Such a
request skips the proxy altogether: no TLS, no body limit, no security headers. Accept this only on a host where you trust
all of them, and only with demonstration data. Never switch on the proxy's `forwardedHeaders.insecure` option: it would
extend the same trust to the whole internet.

The stricter alternative is a dedicated network that holds only the proxy, `web` and `api`, with `TRUST_PROXY` and
`PROXY_NETWORK` set to its range. It needs a change to the proxy (connect it to that network) and to the Compose file
(the network name and the `traefik.docker.network` labels).

## Deploy

`deploy/deploy.sh` is not used here. It needs a release tag, `vMAJOR.MINOR.PATCH`, and pulls the images of that release from
the registry. Those images are also built for another api address. Run the steps by hand instead:

```bash
# 1. Build both images from the checkout.
dc build

# 2. Start the database and apply the migrations.
dc up -d --wait db
dc run --rm --no-deps api node dist/migrate.js

# 3. With the storage profile: create the Garage layout, bucket and key. Safe to run again.
COMPOSE_FILE_PROD=docker/compose.pretesting.yml bash deploy/storage-init.sh

# 4. Start everything and wait for the health checks.
dc up -d --wait

# 5. Check through the proxy and HTTPS: the api address first, then the web address.
bash deploy/smoke.sh https://nomodesk.example.org/api https://nomodesk.example.org
```

The last line of step 3 names `http://storage:3900`. Ignore it and keep `http://nomodesk-storage:3900`.

The first certificate can take a minute. If the smoke test fails on HTTPS only, read the proxy's log.

Load the demo data as [deploy.md](deploy.md) describes under "Demonstration server and seed data", with the `dc` of this page.

To update, check out the new commit and run the steps again. Migrations are forward-only and nothing rolls back by itself.

## Limits

- **The proxy's access log must stay off.** Calendar-feed URLs (`/ical/<token>`) and reset and invitation links carry
  credentials. Caddy removes them from its logs in production; Traefik labels cannot do that. With the access log on, the
  tokens of every project user land in it. The proxy's error and debug logs are outside this stack too: keep the level at
  its default. To check, list the proxy's start arguments and make sure none begins with `--accesslog` (the container
  name is the proxy's, `coolify-proxy` under Coolify):
  `docker inspect coolify-proxy --format '{{join .Args "\n"}}' | grep -i accesslog || echo "access log off"`.
- **Before real data:** a dedicated proxy network (see "Trusted proxy") and a proxy that redacts or does not log request
  paths. Add both to the list in [pre-production-checklist.md](pre-production-checklist.md) when this layout is to carry
  more than demonstration data.
- **The body limit buffers.** Traefik's buffering middleware, which enforces the 25 MB limit on `/api`, also holds each
  api response in the proxy (in memory, then on disk) before sending it on, attachment downloads included.
- **No compression at the proxy.** Caddy compresses responses in production; this layout adds no compression middleware,
  so api responses go out as the api sends them.
- **Backup and restore** use the scripts in `deploy/` as in [deploy.md](deploy.md), with
  `COMPOSE_FILE_PROD=docker/compose.pretesting.yml` set for each of them.
- **The read timeout belongs to the whole proxy.** Traefik sets it per entrypoint, not per project. If a large upload on a slow
  connection is cut off, only a change to the proxy, for every project on the host, can help.
- The proxy limits a request body to 25 MB on `/api` only. The app itself takes no uploads.
- On the shared network Docker also gives `web` and `api` those plain names. A container of another project that looks up `web` or
  `api` there can reach ours. Check that no other project on the host relies on these names across that network.
