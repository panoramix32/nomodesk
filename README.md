# Nomodesk

Practice management for a small Greek law office: matters, clients, steps and deadlines, time, calendar, finance.
pnpm + Turborepo monorepo: Fastify API (`apps/api`), Next.js web app (`apps/web`), shared contract (`packages/shared`),
typed API client (`packages/api-client`), design tokens (`packages/ui-tokens`), Playwright journeys (`e2e`).

## Quickstart

Needs Node.js 22.12 or later (production runs Node 24), Docker, and pnpm through Corepack (`corepack enable`; the
version is pinned in `package.json`).

```bash
pnpm install
cp .env.example .env            # development values; set SEED_USER_PASSWORD (12+ characters) before seeding
docker compose -f docker/compose.dev.yml up -d
pnpm db:migrate
pnpm db:seed
pnpm dev
```

`pnpm dev` starts the API on `PORT` (default 8080) and the web app on `WEB_PORT` (default 3000) in one process tree
and stops both on Ctrl+C or SIGTERM. Check them at <http://localhost:8080/health> and <http://localhost:3000/healthz>.
On Windows, Ctrl+C of `pnpm dev` may leave a process behind; stop it in Task Manager (a to-do for the user, not fixed in v1).
Mailpit, the local mail catcher, shows outgoing mail at <http://localhost:8025>.

## Scripts (repository root)

| Command | What it does |
|---|---|
| `pnpm dev` | API and web with reload; builds the workspace packages they import first |
| `pnpm build` | production build of every package (`apps/api/dist`, Next.js standalone output) |
| `pnpm lint` | ESLint in every package |
| `pnpm typecheck` | TypeScript in every package (builds the packages it imports first) |
| `pnpm test:unit` | unit and component tests; reports in `<package>/.forge-report/unit.json` |
| `pnpm test:integration` | API tests against Postgres (`eval "$(node scripts/gate.mjs env)"` first, then start `docker/compose.test.yml`) |
| `pnpm test:e2e` | Playwright journeys against the built web app |
| `pnpm db:migrate` | applies the SQL migrations in `apps/api/drizzle/` to `DATABASE_URL` |
| `pnpm db:seed` | loads the demo practice (`pnpm db:seed --reset` re-seeds; only with `DEMO_MODE=true`) |
| `pnpm db:generate` | generates a migration from the Drizzle schema |
| `pnpm set-password` | sets a user's password from standard input (operator command) |
| `pnpm format` | Prettier over the source files (`pnpm format:check` only reports) |

The quality gate is `node scripts/gate.mjs quick|full|release` (see `CLAUDE.md`).

## Operations documents

Nomodesk is a demonstration system with fictional data. It is not cleared for real client data.

- [Deploying and operating](docs/deploy.md): server setup, domains, storage, the first administrator (`create-admin`),
  seed, users, updates, logs and the calendar-feed path, backup and restore.
- [Pre-production checklist](docs/pre-production-checklist.md): the 12 items to close before any real client data.
- [Data-processing agreement template](docs/dpa-template.md): for the controller and its lawyer to fill in.
- [Subprocessors](docs/subprocessors.md): the roles to name before real data.

## Conventions

- Every variable the apps read is listed in `.env.example`; an empty value means "not set".
- Workspace packages are ESM and compiled with `tsc` (NodeNext): relative imports carry the `.js` extension.
- `@nomodesk/shared` and `@nomodesk/api-client` export their TypeScript sources under the `@nomodesk/source`
  condition, used by `pnpm dev` for the API and by the vitest configs, and their compiled `dist/` otherwise.
- Tests-first files (with acceptance ids) live in `apps/api/test/ac/`, `apps/web/test/ac/`, `packages/shared/test/ac/`,
  `packages/repo-checks/test/` and `e2e/tests/`; other tests sit next to the code they test.
- Product specification, acceptance criteria and task cards: `.forge/spec/`.
