# TASK CARDS — build plan
> One card = one builder delegation. Cards in the same wave have **disjoint file scopes** and run in parallel, each in its own git worktree (≤ `build.maxParallel`, 3).
> Wave 0 = scaffold. Each later wave ends in a demonstrable feature.
> The machine-readable copy lives in `.forge/spec/cards.json` and matches this file (both are generated from one source). The orchestrator reads it to install deps, run builders, check scopes, size the budget, and `wave commit` requires every card of the wave to be `done` (reviewed) or `deferred`.

## Rules that hold for every card
- **Contract first.** `packages/shared` (schemas, route table, domain functions) and `packages/api-client` are written in wave 0 by T-3. Web and API cards of one wave build in parallel against it. A consumer never guesses a name: if the contract is wrong or incomplete, the builder stops and reports; the wave's contract owner (T-8 in wave 1, T-18 in wave 2, T-23 in wave 3) makes the correction.
- **No shared registry edits.** API modules are autoloaded from `apps/api/src/modules/*/routes.ts`; seed steps from `apps/api/src/seed/steps/`; message namespaces are one JSON file each; all scripts and environment variables exist from T-1. The only integration files that change after wave 0 are named on the owning card.
- **Tests.** Tests-first files (with AC ids) are written by the test-engineer under `apps/api/test/ac/`, `apps/web/test/ac/`, `packages/shared/test/ac/`, `packages/repo-checks/test/` and `e2e/tests/`; they are outside every card scope and frozen for the wave. Builders add co-located tests without AC ids inside their scope.
- **Do not render what does not work yet.** A control whose feature arrives in a later wave is left out, not shown disabled.
- **Every screen** uses `QueryBoundary` for loading and error states, takes all text from its message namespace, and passes axe.
- **Every route** is registered with `defineRoute` from its contract entry, filters by `practice_id` from `request.auth`, and records its audit row (SPEC §7).
- An AC listed on two cards needs both; its wave is the wave of the later card.
- **Two clocks (SPEC §2.5).** Business dates come from `app.clock` (pinned by `FIXED_NOW` in tests). Session, token and rate-limit expiry use system time; audit retention uses the database's `now()`. Never mix them.
- **Full scope** by the user's decision (ruling 2026-12-14T18:12:24.692Z): no card is deferred and all waves run in sequence. AC-OPS-2 (backup drill) is the one deferred criterion (ruling 2026-12-14T18:08:23.947Z) and no card carries it.

## Waves
| Wave | Outcome | Cards | Sizes | High risk | Budget (effective tokens) | Order inside the wave |
|---|---|---|---|---|---|---|
| 0 | Scaffold | T-1, T-2, T-3, T-4, T-5 | 3 L, 2 M, 0 S | T-2, T-3, T-5 | 8.9 M | T-1 alone → T-2 and T-3 in parallel → T-4 and T-5 in parallel |
| 1 | First look: sign-in, Σήμερα, Φάκελοι, client card, matter page (design direction check) | T-6, T-7, T-8, T-9, T-10, T-11, T-12, T-13, T-14 | 1 L, 8 M, 0 S | T-6, T-7, T-8, T-11 | 10.3 M | T-6, T-7, T-8 first; T-9 and T-11 to T-14 as slots free up; T-10 after T-6 |
| 2 | Daily work: logging, lookup, new client, new matter, step editing | T-15, T-16, T-17, T-18, T-19, T-20, T-21 | 3 L, 4 M, 0 S | T-16, T-18 | 10.9 M | T-15, T-17, T-18 first; then T-16 (after T-15), T-19, T-21; then T-20 (after T-19 and T-21). The direction check after wave 1 informs the user and does not block this wave (ruling 2026-12-14T18:12:24.692Z) |
| 3 | Office and compliance: calendar with iCal feed, finance, administration, GDPR, legal pages, production wiring | T-22, T-23, T-24, T-25, T-26, T-27, T-28, T-29, T-30 | 1 L, 8 M, 0 S | T-23, T-24, T-25, T-28, T-30 | 10.3 M | T-22, T-23, T-30 first; then T-25 (after T-30), T-26, T-27; then T-24 (after T-22 and T-23), T-28, T-29 |
| **Total** | | **30 cards** | 8 L, 22 M, 0 S | 14 cards | **40.4 M** | maximum parallelism 3 in every wave |

## Interface check (done before G3)
- Every `consumes` entry names its producing card; the producer is in an earlier wave, or in the same wave with a declared dependency (T-2, T-3 → T-1; T-4 → T-3; T-5 → T-2 and T-3; T-10 → T-6; T-16 → T-15; T-20 → T-19 and T-21; T-24 → T-22 and T-23; T-25 → T-30).
- Every route key of SPEC §5 is implemented by exactly one card.
- Every v1 acceptance id is listed by at least one card, and its wave equals the wave of the last card that lists it.
- No two cards of a wave share a file or glob.

## Wave 0 — Scaffold

### T-1 Workspace scaffold and tooling   · size M · wave 0 · agent forge:api-builder · risk normal
- **Goal:** pnpm + Turborepo workspace with every package skeleton, all scripts and all environment variables defined once, so that no later card edits a package.json script, turbo.json or .env.example. Each package has a vitest config that writes `.forge-report/<kind>.json` and one trivial builder test so the gate never runs zero tests. `packages/repo-checks` is the home of repository-level static tests. README quickstart.
- **ACs covered:** AC-SCAF-5
- **File scope (allowed):** `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`, `eslint.config.mjs`, `.prettierrc.json`, `.npmrc`, `.gitignore`, `.env.example`, `README.md`, `apps/api/package.json`, `apps/api/tsconfig.json`, `apps/api/vitest.config.ts`, `apps/api/vitest.integration.config.ts`, `apps/web/package.json`, `apps/web/tsconfig.json`, `packages/shared/package.json`, `packages/shared/tsconfig.json`, `packages/shared/vitest.config.ts`, `packages/api-client/package.json`, `packages/api-client/tsconfig.json`, `packages/api-client/vitest.config.ts`, `packages/ui-tokens/package.json`, `packages/repo-checks/**`, `e2e/package.json`, `e2e/tsconfig.json`
- **Integration files owned this wave:** root package.json scripts, turbo.json, .env.example (all SPEC §17 variables, written once)
- **New dependencies:** `typescript` (dev) in `.`, `turbo` (dev) in `.`, `eslint` (dev) in `.`, `typescript-eslint` (dev) in `.`, `prettier` (dev) in `.`, `vitest` (dev) in `.`, `tsx` (dev) in `.`, `yaml` (dev) in `packages/repo-checks`, `@types/node` (dev) in `.`, `eslint-plugin-react-hooks` (dev) in `.`, `eslint-plugin-jsx-a11y` (dev) in `.`, `vitest` (dev) in `apps/api`, `vitest` (dev) in `apps/web`, `vitest` (dev) in `packages/shared`, `vitest` (dev) in `packages/api-client`, `vitest` (dev) in `packages/repo-checks` (current stable versions, installed by the orchestrator before the wave; builders never touch the lockfile)
- **Inputs to read:** SPEC §12.4 (test locations), §17 (environment variables); plugin `templates/scaffold/` (vitest configs, turbo.json test tasks, per-worker schema contract); stack-api and testing-harness skills (report contract); existing `forge.gate.json`, `docker/`, `deploy/` (do not edit)
- **Done when:** the wave's tests-first tests for these ACs pass; package lint, typecheck and test:unit are green (api cards: test:integration for the card's files too); REPO_MAP updated if the structure changed
- **Interfaces:**
  - produces: workspace packages `@nomodesk/api`, `@nomodesk/web`, `@nomodesk/shared`, `@nomodesk/api-client`, `@nomodesk/ui-tokens`, `@nomodesk/repo-checks`, `@nomodesk/e2e` · root scripts `dev`, `build`, `lint`, `typecheck`, `test:unit`, `test:integration`, `db:migrate`, `db:seed` (the last two delegate to `@nomodesk/api`) · `.env.example` with every variable of SPEC §17 and development values only · vitest configs per package: tests-first files under `test/ac/**`, builder tests under `src/**`, `.claude/` excluded, reports in `.forge-report/` · root script `dev` starts the api on `PORT` (default 8080) and the web on `WEB_PORT` (default 3000) from one command and stops both on SIGTERM
  - consumes: nothing
- **Review focus:** (1) turbo.json declares `TEST_DATABASE_URL`, `FORGE_TEST_WORKERS`, `FORGE_TEST_SCHEMA_PREFIX`, `FIXED_NOW` in the env of the test tasks (turbo strips undeclared variables) (2) no `--passWithNoTests` anywhere; a package without tests fails loudly (3) `.env.example` holds no value that could pass the production secret check; `pnpm dev` works from a fresh clone with only the documented steps
- **Depends on:** nothing

### T-2 Data model and initial migration   · size M · wave 0 · agent forge:api-builder · risk high
- **Goal:** The complete v1 Drizzle schema of SPEC §3 (including the four Better Auth tables with the `auth_` prefix), one generated migration, the two audit_log triggers of SPEC §7, and the migrate entrypoint used by `deploy.sh`.
- **ACs covered:** AC-DATA-1, AC-DATA-2, AC-AUDIT-1, AC-AUDIT-2
- **File scope (allowed):** `apps/api/src/db/schema/**`, `apps/api/src/db/migrate.ts`, `apps/api/src/migrate.ts`, `apps/api/drizzle/**`, `apps/api/drizzle.config.ts`
- **Integration files owned this wave:** apps/api/drizzle/** (the only migration owner in wave 0)
- **New dependencies:** `drizzle-orm` in `apps/api`, `pg` in `apps/api`, `drizzle-kit` (dev) in `apps/api`, `@types/pg` (dev) in `apps/api` (current stable versions, installed by the orchestrator before the wave; builders never touch the lockfile)
- **Inputs to read:** SPEC §3 (tables, keys, indexes, enumerations), §7 (triggers), ADR-4; current Better Auth docs for the core schema of the pinned version (user, session, account, verification)
- **Done when:** the wave's tests-first tests for these ACs pass; package lint, typecheck and test:unit are green (api cards: test:integration for the card's files too); REPO_MAP updated if the structure changed
- **Interfaces:**
  - produces: Drizzle tables exported from `apps/api/src/db/schema/index.ts`: `practices`, `authUser`, `authSession`, `authAccount`, `authVerification`, `people`, `categories`, `templates`, `templateAnchors`, `templateSteps`, `clients`, `matters`, `matterCounters`, `matterPeople`, `matterAnchorDates`, `chains`, `actions`, `events`, `eventLinks`, `attachments`, `invoices`, `payments`, `calendarFeeds`, `auditLog` · `runMigrations(databaseUrl: string): Promise<void>` (apps/api/src/db/migrate.ts) and the CLI `apps/api/src/migrate.ts` → `dist/migrate.js`
  - consumes: nothing
- **Review focus:** (1) migrations use unqualified table names (tests run in a per-worker schema via search_path); the triggers must not hard-code `public` (2) the partial unique index for quick events and the deferrable unique on `template_steps(template_id, position)` exist in the generated SQL (3) `audit_log` has no foreign key; its DELETE trigger compares `at` with the database's `now()`; `calendar_feeds` has no column that could hold a token in clear
- **Depends on:** T-1

### T-3 Shared contract, domain functions and API client   · size L · wave 0 · agent forge:api-builder · risk high
- **Goal:** Everything web and API agree on, frozen before feature work: zod schemas for every request and response of SPEC §5, the route table, the pure domain functions of SPEC §4 and §10, and the typed fetch client derived from the route table (ADR-3). The six `/auth/…` paths served by Better Auth are not entries of the route table.
- **ACs covered:** AC-DOM-1, AC-DOM-2, AC-DOM-3, AC-DOM-4, AC-DOM-5, AC-DOM-6, AC-DOM-7, AC-DOM-8, AC-DOM-9, AC-DOM-10, AC-DOM-11, AC-DOM-12, AC-DOM-13, AC-LIM-1, AC-CONTRACT-1, AC-CONTRACT-2, AC-I18N-2
- **File scope (allowed):** `packages/shared/src/**`, `packages/api-client/src/**`
- **Integration files owned this wave:** packages/shared/src/index.ts and routes.ts (shared schema index and route registry)
- **New dependencies:** `zod` in `packages/shared`, `better-auth` in `packages/api-client` (current stable versions, installed by the orchestrator before the wave; builders never touch the lockfile)
- **Inputs to read:** SPEC §3.1, §4 (all rules), §5 (route table, limits), §6, §10; prototype functions `tplSteps`, `workday`, `norm`, `stepmv`, `dupCheck`, `fmin`, `fhrs`, `eur2` for behaviour; current Better Auth client docs for the wrapper names
- **Done when:** the wave's tests-first tests for these ACs pass; package lint, typecheck and test:unit are green (api cards: test:integration for the card's files too); REPO_MAP updated if the structure changed
- **Interfaces:**
  - produces: route table `routes` and type `RouteDef` (packages/shared/src/routes.ts) with keys: `routes.health`, `routes.config`, `routes.me`, `routes.meReadySeen`, `routes.meExport`, `routes.calendarFeedStatus`, `routes.calendarFeedCreate`, `routes.calendarFeedRevoke`, `routes.practiceSummary`, `routes.peopleList`, `routes.categoriesList`, `routes.templatesList`, `routes.register`, `routes.clientsList`, `routes.clientDuplicates`, `routes.clientCard`, `routes.clientCreate`, `routes.clientUpdate`, `routes.clientExport`, `routes.clientDelete`, `routes.matterNextCode`, `routes.matterOpen`, `routes.matterPage`, `routes.matterUpdate`, `routes.matterArchive`, `routes.matterReopen`, `routes.matterAnchorDates`, `routes.chainReplaceSteps`, `routes.timeline`, `routes.eventCreate`, `routes.eventUpdate`, `routes.eventDelete`, `routes.attachmentUpload`, `routes.attachmentDownload`, `routes.attachmentDelete`, `routes.today`, `routes.actionCreate`, `routes.actionUpdate`, `routes.actionDelete`, `routes.actionComplete`, `routes.actionReopen`, `routes.actionQuickTime`, `routes.lookup`, `routes.calendar`, `routes.calendarFeedIcs`, `routes.financeStatement`, `routes.invoicesList`, `routes.invoiceRecord`, `routes.invoiceDelete`, `routes.paymentRecord`, `routes.paymentDelete`, `routes.categoryCreate`, `routes.categoryUpdate`, `routes.templateCreate`, `routes.templateSave`, `routes.templateReview`, `routes.templateArchive`, `routes.usersList`, `routes.userInvite`, `routes.userUpdate`, `routes.userResendInvite`, `routes.userRemove`, `routes.externalCreate`, `routes.externalUpdate`, `routes.auditList` · zod schemas and inferred types named in SPEC §5, one file per domain: `common.ts`, `auth.ts`, `people.ts`, `taxonomy.ts`, `clients.ts`, `matters.ts`, `actions.ts`, `events.ts`, `attachments.ts`, `search.ts`, `calendar.ts`, `finance.ts`, `admin.ts`, `audit.ts`, `privacy.ts`; `ProblemSchema` in `problem.ts`; enums `EVENT_KINDS`, `CLIENT_TYPES`; includes `InviteUserResponse` `{ user, inviteSent }`, `PublicConfigResponse` `{ demoMode, mailEnabled, version }` (the only carrier of those flags), `CalendarFeedStatus`, `CalendarFeedCreated` · `rollToWorkingDay(date: string): string` · `addOffset(base: string, value: number, unit: "days" | "months"): string` · `instantiateTemplate(template: Template, input: { openedOn: string; leadPersonId: string; anchorDates: Record<string, string | null> }): InstantiatedStep[]` · `moveStep(steps: EditableStep[], index: number, direction: -1 | 1): EditableStep[]` · `normalizeGreek(text: string): string` · `formatMatterCode(year: number, seq: number): string` · `todayInAthens(now: Date): string` · `eventAmountCents(minutes: number, rateCents: number): number` · `dropboxUrl(ref: string): string` · `EventLinkInput` (zod) and `inferLinkKind(url: string): "dropbox" | "email" | "other"` · formatters `formatDate`, `formatDateShort`, `formatDateLong`, `formatTime`, `formatMoney`, `formatMinutes`, `formatHours`, `parseMoneyInput`, `parseDateInput` (packages/shared/src/domain/format.ts) · `createApiClient(options: { baseUrl: string; fetch?: typeof fetch }): ApiClient` with `request<K extends RouteKey>(key: K, input: RouteInput<K>): Promise<RouteOutput<K>>` · `ApiError` `{ status: number; code: string; requestId: string; errors?: { path: string; code: string }[] }` · auth wrappers `signIn(email, password)`, `signOut()`, `requestPasswordReset(email)`, `resetPassword(token, newPassword)`, `changePassword(currentPassword, newPassword)` (packages/api-client/src/auth.ts) · `uploadAttachment(eventId: string, file: File): Promise<Attachment>`, `attachmentDownloadUrl(id: string): string`, `clientExportUrl(id: string): string`
  - consumes: nothing
- **Review focus:** (1) month arithmetic at month ends and across a year boundary; a deadline step on a weekend is not rolled (2) `normalizeGreek` handles final sigma, dialytika with tonos (ΐ, ΰ) and Latin text (Nordwind) (3) every schema rejects unknown keys on requests (`strict`) so a client cannot send `steps` or `rateCents` where the route does not define them
- **Depends on:** T-1

### T-4 Web foundation: shell, tokens, primitives, i18n, error pages, e2e harness   · size L · wave 0 · agent forge:web-builder · risk normal
- **Goal:** A Next.js standalone app that renders the Folio shell from `tokens.json`: generated CSS variables and Tailwind theme (light only), UI primitives, next-intl with one empty JSON file per namespace, TanStack Query provider, the API client singleton, `AuthGate`, `QueryBoundary`, 404 and error pages, nonce CSP middleware, `usePublicConfig`, and the Playwright harness on the built standalone server. The web `dev` script listens on `WEB_PORT`. A `/healthz` route handler answers 200 from wave 0, and the CSP is set by middleware on every HTML response, including the not-found page.
- **ACs covered:** AC-SEC-4, AC-UI-1, AC-UX-1, AC-UX-2, AC-UX-3, AC-UX-4, AC-A11Y-1, AC-I18N-1, AC-SCAF-5
- **File scope (allowed):** `apps/web/src/**`, `apps/web/messages/**`, `apps/web/public/**`, `apps/web/next.config.ts`, `apps/web/postcss.config.mjs`, `apps/web/vitest.config.ts`, `apps/web/test/setup/**`, `packages/ui-tokens/src/**`, `packages/ui-tokens/scripts/**`, `packages/ui-tokens/tokens.json`, `e2e/playwright.config.ts`, `e2e/global-setup.ts`, `e2e/fixtures/**`
- **Integration files owned this wave:** apps/web/src/nav.ts (navigation registry; ships with no destination enabled), apps/web/src/i18n/messages.ts (namespace index; lists every namespace of the repo map so no later card edits it), apps/web/src/app/layout.tsx
- **New dependencies:** `next` in `apps/web`, `react` in `apps/web`, `react-dom` in `apps/web`, `next-intl` in `apps/web`, `@tanstack/react-query` in `apps/web`, `react-hook-form` in `apps/web`, `@hookform/resolvers` in `apps/web`, `tailwindcss` (dev) in `apps/web`, `@tailwindcss/postcss` (dev) in `apps/web`, `postcss` (dev) in `apps/web`, `@types/react` (dev) in `apps/web`, `@types/react-dom` (dev) in `apps/web`, `@vitejs/plugin-react` (dev) in `apps/web`, `jsdom` (dev) in `apps/web`, `@testing-library/react` (dev) in `apps/web`, `@testing-library/user-event` (dev) in `apps/web`, `@testing-library/jest-dom` (dev) in `apps/web`, `msw` (dev) in `apps/web`, `@playwright/test` (dev) in `e2e`, `@axe-core/playwright` (dev) in `e2e`, `zod` in `apps/web` (current stable versions, installed by the orchestrator before the wave; builders never touch the lockfile)
- **Inputs to read:** SPEC §2.1, §2.2, §4.8, §4.9, §10, §11.1, ADR-2; `.forge/design/web/selected/tokens.json` (copy into packages/ui-tokens), README.md (components, accessibility), prototype `shell()` and CSS for the header, toggles, ledgers, notices; stack-web-docker skill (standalone, e2e setup)
- **Done when:** the wave's tests-first tests for these ACs pass; package lint, typecheck and test:unit are green (api cards: test:integration for the card's files too); REPO_MAP updated if the structure changed
- **Interfaces:**
  - produces: UI primitives in `apps/web/src/components/ui/`: `Button`, `Field`, `TextInput`, `DateInput`, `Select`, `Checkbox`, `ToggleGroup`, `SectionHead`, `Ledger`, `Notice`, `EmptyState`, `ErrorState`, `Skeleton`, `Dialog`, `Kbd`, `WhoBadge` · `QueryBoundary` (props `{ query: UseQueryResult<T>; empty?: (data: T) => boolean; emptyState?: ReactNode; children: (data: T) => ReactNode }`) · `useToast(): { show(message: string, action?: { label: string; onAction(): void }): void }` and `useAnnounce(): (message: string) => void` · `api` (apps/web/src/lib/api.ts): the `ApiClient` instance bound to `NEXT_PUBLIC_API_URL` · `useMe(): UseQueryResult<MeResponse>` and `AuthGate` (redirects to `/signin?next=` on 401) · `AppShell` (apps/web/src/components/shell/AppShell.tsx) rendering header navigation from `ENABLED_NAV` · `NAV_ITEMS` and `ENABLED_NAV: NavKey[]` (apps/web/src/nav.ts) · message namespaces as files `apps/web/messages/el/<ns>.json`: common, errors, auth, account, today, register, client, matter, timeline, steps, composer, lookup, newClient, newMatter, calendar, finance, settings, privacy, legal · CSS variables `--color-*`, `--font-*`, `--space-*`, `--radius-*` and the Tailwind theme generated from tokens.json (packages/ui-tokens) · e2e harness: `e2e/playwright.config.ts` (built standalone server + API on the test database, `FIXED_NOW`, projects `chromium` and `webkit-smoke`), fixtures `signInAs(page, key)` and `expectNoAxeViolations(page)` · `usePublicConfig(): UseQueryResult<PublicConfigResponse>` (apps/web/src/lib/config.ts), the only reader of `demoMode` and `mailEnabled` · web route `GET /healthz` (apps/web/src/app/healthz/route.ts): 200 `{ status: "ok", version }` without a session; the path the wave 0 checks, the e2e harness and `pnpm dev` use to see that the web server is up
  - consumes: `createApiClient…` from T-3 · `ApiError` from T-3 · `routes.me` from T-3 · `routes.config` from T-3
- **Review focus:** (1) nothing in the HTML or the bundle requests a third-party origin (fonts are the system stacks of tokens.json) (2) focus moves to `main` on client navigation and the skip link is the first tab stop (3) the error page shows the request id and never the error message of an exception
- **Depends on:** T-1, T-3

### T-5 API foundation: app factory, config, security plugins, error model, health, jobs   · size L · wave 0 · agent forge:api-builder · risk high
- **Goal:** The Fastify application every module plugs into: zod-parsed environment with the production refusals, pino with redaction, problem+json errors, helmet, CORS, Origin check, body limit, rate-limit plugin, default-deny authentication with a pluggable session resolver, the audit recorder interface, clock, database client and transaction helper, pluggable health checks, pg-boss job registry, `defineRoute`, OpenAPI, module autoload, `/health` and `/config`, and the integration test setup (one schema per vitest worker). Request logs carry the route pattern, never the raw URL (a calendar-feed token is part of a URL). The Origin rule has three cases: foreign Origin → 403; cookie without Origin → 403; neither → on to authentication.
- **ACs covered:** AC-SCAF-1, AC-SCAF-2, AC-SCAF-3, AC-SCAF-4, AC-SCAF-6, AC-SEC-1, AC-SEC-2, AC-SEC-3, AC-SEC-5, AC-PERM-1, AC-SCAF-5
- **File scope (allowed):** `apps/api/src/app.ts`, `apps/api/src/server.ts`, `apps/api/src/config/**`, `apps/api/src/plugins/**`, `apps/api/src/lib/**`, `apps/api/src/db/client.ts`, `apps/api/src/modules/system/**`, `apps/api/test/setup/**`, `apps/api/test/helpers/**`
- **Integration files owned this wave:** apps/api/src/app.ts (modules are autoloaded from `src/modules/*/routes.ts`; no later card edits app.ts)
- **New dependencies:** `fastify` in `apps/api`, `fastify-type-provider-zod` in `apps/api`, `@fastify/helmet` in `apps/api`, `@fastify/cors` in `apps/api`, `@fastify/rate-limit` in `apps/api`, `@fastify/swagger` in `apps/api`, `@fastify/autoload` in `apps/api`, `pino` in `apps/api`, `pg-boss` in `apps/api`, `zod` in `apps/api`, `fastify-plugin` in `apps/api` (current stable versions, installed by the orchestrator before the wave; builders never touch the lockfile)
- **Inputs to read:** SPEC §2.3 to §2.5, §5 (error model, rate limits), §6 (AuthContext, CSRF), §7 (recorder contract, fail closed), §11.1, §17; stack-api skill (config, logging, health, tests); plugin `templates/scaffold/apps/api/test-setup/db.ts`
- **Done when:** the wave's tests-first tests for these ACs pass; package lint, typecheck and test:unit are green (api cards: test:integration for the card's files too); REPO_MAP updated if the structure changed
- **Interfaces:**
  - produces: `buildApp(overrides?: AppOverrides): Promise<FastifyInstance>` (apps/api/src/app.ts); `AppOverrides` `{ config?: Partial<Env>; clock?: Clock; sessionResolver?: SessionResolver; audit?: AuditRecorder; mailer?: unknown; storage?: unknown }` · `defineRoute(app, route: RouteDef, handler)` (apps/api/src/lib/route.ts): registers a contract entry with its zod schemas and its auth level · `AuthContext` `{ personId: string; practiceId: string; isAdmin: boolean; authUserId: string }` on `request.auth`; `SessionResolver = (request) => Promise<AuthContext | null>`; `app.setSessionResolver(fn)` · `AuditRecorder` `{ record(db: Db | Tx, entry: AuditEntry): Promise<void> }`, `AuditEntry`, `app.audit`, `app.setAuditRecorder(recorder)` (apps/api/src/lib/audit.ts) · `Clock` `{ now(): Date; today(): string }` on `app.clock` · `app.db`, types `Db` and `Tx`, `withTransaction(db, fn)` (apps/api/src/db/client.ts) · `AppError` and `problem(status: number, code: string, extra?: object)` (apps/api/src/lib/problem.ts) · `app.health.register(name: string, check: () => Promise<"ok" | "off" | "error">)` · `app.jobs.register(name: string, cron: string, handler: () => Promise<void>)` · `app.config: Env` (apps/api/src/config/env.ts) with every variable of SPEC §17, including `PUBLIC_WEB_URL` and `PUBLIC_API_URL` · rate-limit helper `limit(app, { key, max, windowMs })` for per-route limits · test helpers `createTestApp(overrides?)`, `asPerson(fixture)` (a fake SessionResolver), `RecordingAudit` (apps/api/test/helpers/) · implementations of `routes.health` and `routes.config` (apps/api/src/modules/system/routes.ts)
  - consumes: `runMigrations…` from T-2 · `RouteDef` from T-3 · `ProblemSchema` from T-3 · `routes.health` from T-3 · `routes.config` from T-3
- **Review focus:** (1) `trustProxy` comes from `TRUST_PROXY` and is never `true`; the rate-limit key falls back to the IP only when there is no person (2) a zod validation error never echoes the offending value (a password, a note) in the problem body (3) a module that registers a route without `defineRoute` still falls under the default-deny hook; no log line contains a raw request URL
- **Depends on:** T-2, T-3

## Wave 1 — First look: sign-in, Σήμερα, Φάκελοι, client card, matter page (design direction check)

### T-6 Auth and session API   · size L · wave 1 · agent forge:api-builder · risk high
- **Goal:** Better Auth behind an allow-list of six paths (sign-in, sign-out, request-password-reset, reset-password, change-password, get-session; every other `/auth/…` path answers 404 before the library is called), sign-up disabled, Argon2id, sessions with a 12-hour idle timeout and a 7-day absolute lifetime enforced by one function in the session resolver and in a Better Auth hook on `GET /auth/get-session`, password reset and change, the resolver that maps a session to an active person, sign-in and reset rate limits, the 300-per-minute limit keyed by person, the mailer with Greek reset and invitation templates, `GET /me`, `POST /me/ready-seen`, the `AuthAdmin` service (invitations work with and without mail), the `auth.cleanup` job and the `set-password` CLI.
- **ACs covered:** AC-AUTH-1, AC-AUTH-2, AC-AUTH-3, AC-AUTH-4, AC-AUTH-5, AC-AUTH-6, AC-AUTH-7, AC-AUTH-8, AC-AUTH-9, AC-AUTH-10, AC-AUTH-11, AC-AUTH-12, AC-AUTH-13, AC-AUTH-19, AC-MAIL-1, AC-SEC-8, AC-AUDIT-5, AC-NFR-2, AC-AUTH-21, AC-AUTH-22
- **File scope (allowed):** `apps/api/src/modules/auth/**`, `apps/api/src/modules/mail/**`, `apps/api/src/cli/**`, `apps/api/drizzle/**`, `apps/api/src/db/schema/auth.ts`
- **Integration files owned this wave:** apps/api/drizzle/** in wave 1 (only if the Better Auth tables of T-2 need a corrective migration; otherwise untouched)
- **New dependencies:** `better-auth` in `apps/api`, `@node-rs/argon2` in `apps/api`, `nodemailer` in `apps/api`, `@types/nodemailer` (dev) in `apps/api` (current stable versions, installed by the orchestrator before the wave; builders never touch the lockfile)
- **Inputs to read:** SPEC §5.1, §6, §7 (sign-in rows), §10 (mail templates), §11.1, ADR-5, ADR-6; current Better Auth docs: Fastify integration, email and password options, session options, Drizzle adapter (verify every option name before coding)
- **Done when:** the wave's tests-first tests for these ACs pass; package lint, typecheck and test:unit are green (api cards: test:integration for the card's files too); REPO_MAP updated if the structure changed
- **Interfaces:**
  - produces: the real `SessionResolver`, registered by the auth module (a person with `active = false` resolves to null) · `AuthAdmin` (apps/api/src/modules/auth/admin.ts): `createUserWithPassword(tx, input: { email: string; name: string; password: string }): Promise<{ authUserId: string }>`, `createInvitedUser(tx, input: { email: string; name: string }): Promise<{ authUserId: string }>`, `sendInvite(personId: string): Promise<{ sent: boolean }>` (false when mail is disabled; never throws for that reason), `setPassword(authUserId: string, password: string): Promise<void>` (revokes sessions), `revokeSessions(authUserId: string): Promise<void>`, `deleteAuthUser(tx, authUserId: string): Promise<void>` · `Mailer` `{ send(message: { to: string; template: "reset" | "invite"; data: object }): Promise<void>; enabled: boolean }` and `CapturingMailer` for tests (apps/api/src/modules/mail/) · implementation of `routes.me` and `routes.meReadySeen`; Better Auth endpoints under `/auth/*` · CLI `apps/api/src/cli/set-password.ts` → `dist/cli/set-password.js <email>` (password from stdin)
  - consumes: `buildApp…` from T-5 · `defineRoute…` from T-5 · `AuthContext` from T-5 · `AuditRecorder` from T-5 · `app.jobs.register…` from T-5 · rate-limit helper `limit…` from T-5 · `authUser` from T-2 · `people` from T-2 · `routes.me` from T-3 · `routes.meReadySeen` from T-3
- **Review focus:** (1) timing and body of the sign-in answer are the same for an unknown email and a wrong password; the reset request never reveals whether the email exists (2) the reset link and the session token never appear in logs (pino redaction covers Better Auth's own logging) (3) an invited user without a password cannot sign in; a deactivated person's valid session is rejected on the next request; the absolute lifetime is checked on `created_at`, which a session refresh must not rewrite
- **Depends on:** T-5

### T-7 Audit log: recorder, query API and retention   · size M · wave 1 · agent forge:api-builder · risk high
- **Goal:** The Postgres audit recorder behind the `AuditRecorder` interface (same transaction for writes, throws on failure), `GET /audit` for admins with filters and cursor paging, and the daily retention job.
- **ACs covered:** AC-AUDIT-6, AC-AUDIT-8, AC-AUDIT-9
- **File scope (allowed):** `apps/api/src/modules/audit/**`
- **Integration files owned this wave:** none
- **New dependencies:** none
- **Inputs to read:** SPEC §2.3, §3 (`audit_log`), §7; T-5 `AuditRecorder` and `AuditEntry`
- **Done when:** the wave's tests-first tests for these ACs pass; package lint, typecheck and test:unit are green (api cards: test:integration for the card's files too); REPO_MAP updated if the structure changed
- **Interfaces:**
  - produces: `PgAuditRecorder` registered through `app.setAuditRecorder` by the audit module · implementation of `routes.auditList` · job `audit.retention` and its handler `purgeAuditLog(db, months: number): Promise<number>`, which takes no clock argument: it deletes rows whose `at` is older than SQL `now()` minus the given months (SPEC §2.3, §7) · `auditRepo.listForClient(db, practiceId: string, clientId: string): Promise<AuditRow[]>` and `auditRepo.listForActor(db, practiceId: string, personId: string): Promise<AuditRow[]>`
  - consumes: `AuditRecorder` from T-5 · `defineRoute…` from T-5 · `app.jobs.register…` from T-5 · `auditLog` from T-2 · `routes.auditList` from T-3
- **Review focus:** (1) `meta` is built from an allow-list of keys (field names, counts, lengths); a caller cannot pass free text through it (2) the recorder never swallows an insert error (fail closed) (3) cursor paging is stable when many rows share one timestamp
- **Depends on:** T-5

### T-8 Clients, matters and register: read API   · size M · wave 1 · agent forge:api-builder · risk high
- **Goal:** Read side of the practice: people, categories and templates lists, practice summary for the ready screen, the register grouped by client or category, the client card and the matter page, each scoped by `practice_id` and audited.
- **ACs covered:** AC-PERM-3, AC-MATTER-4, AC-NFR-1, AC-AUDIT-3, AC-AUDIT-4, AC-AUDIT-6, AC-REG-1, AC-REG-2, AC-REG-3, AC-CLIENT-1, AC-CLIENT-2, AC-MATTER-1, AC-MATTER-3, AC-MATTER-7, AC-AUTH-16
- **File scope (allowed):** `apps/api/src/modules/clients/**`, `apps/api/src/modules/matters/**`, `apps/api/src/modules/people/**`, `apps/api/src/modules/taxonomy/**`, `apps/api/src/modules/practice/**`, `packages/shared/src/**`, `packages/api-client/src/**`
- **Integration files owned this wave:** packages/shared/src/** and packages/api-client/src/** in wave 1 (contract owner: any contract correction of this wave goes through this card)
- **New dependencies:** none
- **Inputs to read:** SPEC §3, §4.7 (register rule), §5, §7; prototype `vRegister`, `mline`, `vClient`, `vMatter`, `vReady` for what each response must carry
- **Done when:** the wave's tests-first tests for these ACs pass; package lint, typecheck and test:unit are green (api cards: test:integration for the card's files too); REPO_MAP updated if the structure changed
- **Interfaces:**
  - produces: implementations of `routes.peopleList`, `routes.categoriesList`, `routes.templatesList`, `routes.practiceSummary`, `routes.register`, `routes.clientsList`, `routes.clientCard`, `routes.matterPage` · `clientsRepo.getById(db, practiceId: string, clientId: string)`, `mattersRepo.getById(db, practiceId: string, matterId: string)`, `mattersRepo.assertActive(db, practiceId: string, matterId: string)` · `peopleRepo.getById(db, practiceId: string, personId: string)` and `peopleRepo.listActive(db, practiceId: string)` · `taxonomyRepo.getTemplate(db, practiceId: string, templateId: string): Promise<Template>`
  - consumes: `defineRoute…` from T-5 · `AuthContext` from T-5 · `AuditRecorder` from T-5 · `clients` from T-2 · `matters` from T-2 · `routes.peopleList` from T-3 · `routes.categoriesList` from T-3 · `routes.templatesList` from T-3 · `routes.practiceSummary` from T-3 · `routes.register` from T-3 · `routes.clientsList` from T-3 · `routes.clientCard` from T-3 · `routes.matterPage` from T-3
- **Review focus:** (1) a client with only archived matters, or with none, still appears (closing line of the register; empty card) (2) no N+1: the register and the client card are built from a fixed number of queries (3) the note excerpt on a folder card is cut on a character boundary and never mid-surrogate
- **Depends on:** T-5

### T-9 Timeline, steps, Σήμερα and one-click time: API   · size M · wave 1 · agent forge:api-builder · risk normal
- **Goal:** The matter timeline (cursor paging), `GET /today` with the three windows and the logged-today panel, complete and reopen, and one-click time with one quick event per step, author and day.
- **ACs covered:** AC-TODAY-2, AC-TIME-2, AC-TIME-3, AC-ACT-1, AC-ACT-2, AC-MATTER-2, AC-AUDIT-3, AC-AUDIT-4, AC-AUDIT-7, AC-NFR-1, AC-TODAY-1, AC-TODAY-6, AC-TIME-1
- **File scope (allowed):** `apps/api/src/modules/actions/**`, `apps/api/src/modules/events/**`, `apps/api/src/modules/today/**`
- **Integration files owned this wave:** none
- **New dependencies:** none
- **Inputs to read:** SPEC §4.1, §4.2, §4.3, §5, §7; prototype `overdue`, `dueToday`, `upcoming`, `trow`, `quick` handler, `matterEvents`
- **Done when:** the wave's tests-first tests for these ACs pass; package lint, typecheck and test:unit are green (api cards: test:integration for the card's files too); REPO_MAP updated if the structure changed
- **Interfaces:**
  - produces: implementations of `routes.today`, `routes.timeline`, `routes.actionComplete`, `routes.actionReopen`, `routes.actionQuickTime` · `actionsRepo.create(tx, input: NewAction): Promise<Step>` and `actionsRepo.complete(tx, practiceId: string, actionId: string, personId: string): Promise<Step>` · `eventsRepo.insert(tx, input: NewEvent): Promise<TimelineEvent>` and `resolveRateCents(tx, matterId: string, authorPersonId: string): Promise<number>`
  - consumes: `defineRoute…` from T-5 · `AuthContext` from T-5 · `AuditRecorder` from T-5 · `Clock` from T-5 · `actions` from T-2 · `events` from T-2 · `todayInAthens…` from T-3 · `eventAmountCents…` from T-3 · `routes.today` from T-3 · `routes.timeline` from T-3 · `routes.actionComplete` from T-3 · `routes.actionReopen` from T-3 · `routes.actionQuickTime` from T-3
- **Review focus:** (1) two +15′ clicks sent at the same moment end as one event with 30 minutes (upsert on the partial unique index, not read-then-write) (2) quick time on a completed step or an archived matter is refused with 409 (3) a step due today on a matter archived an hour ago is not on Σήμερα
- **Depends on:** T-5

### T-10 Demo seed and seed command   · size M · wave 1 · agent forge:api-builder · risk normal
- **Goal:** The prototype's data as an idempotent, guarded seed with dates relative to the seed day, users created through `AuthAdmin`, and the e2e global setup that migrates and seeds the test database.
- **ACs covered:** AC-SEED-1, AC-SEED-2, AC-SEED-3, AC-SEED-4, AC-SEED-5
- **File scope (allowed):** `apps/api/src/seed/**`, `apps/api/src/seed.ts`, `e2e/global-setup.ts`
- **Integration files owned this wave:** e2e/global-setup.ts in wave 1
- **New dependencies:** none
- **Inputs to read:** SPEC §9 (content, additions, relative dates, guards); the `DATA` object and the template block `X` in `.forge/design/web/selected/prototype/index.html` (lines 337 to 620): copy texts exactly, do not invent or correct legal content
- **Done when:** the wave's tests-first tests for these ACs pass; package lint, typecheck and test:unit are green (api cards: test:integration for the card's files too); REPO_MAP updated if the structure changed
- **Interfaces:**
  - produces: `runSeed(db, options: { today: string; password: string; reset: boolean; demoMode: boolean }): Promise<SeedSummary>` (apps/api/src/seed/index.ts), which runs `apps/api/src/seed/steps/*.ts` in file-name order · seed step contract: each step file default-exports `(ctx: SeedContext) => Promise<void>`; `SeedContext` `{ db; today; ids: Record<string, string>; password }` · `SEED_UPLOADS: { eventKey: string; fileName: string }[]` (apps/api/src/seed/data/uploads.ts): the 10 non-Dropbox file names of the prototype · CLI `apps/api/src/seed.ts` → `dist/seed.js [--reset]`
  - consumes: `AuthAdmin` from T-6 · `people` from T-2 · `matterCounters` from T-2 · `normalizeGreek…` from T-3 · `formatMatterCode…` from T-3
- **Review focus:** (1) seeded on 31 December or on a leap day, every date is still valid and the 2 / 6 / 11 split holds (2) `--reset` deletes business rows only: never `audit_log`, never the practice row (3) `created_at` of seeded events follows their date and start time, so "newest first" lists are deterministic
- **Depends on:** T-6

### T-11 Web: sign-in, ready screen, password recovery, account, sign-out, shell   · size M · wave 1 · agent forge:web-builder · risk high
- **Goal:** S-WEB-1, S-WEB-2, S-WEB-17 and S-WEB-18: the sign-in page with the design's copy and an empty form, the one-time ready screen, forgot and reset password pages (also used by invitations), the account page with change password, the account menu with sign-out, the demo notice, the "Μενού" button below 820 px, and the enabled navigation for this wave. The demo notice and the mail-disabled message read `GET /config` only.
- **ACs covered:** AC-AUTH-14, AC-AUTH-15, AC-AUTH-16, AC-AUTH-17, AC-AUTH-18, AC-AUTH-20, AC-ACCT-1, AC-ACCT-2, AC-ACCT-3, AC-SEED-6, AC-NAV-1, AC-NAV-2, AC-SEC-6, AC-NFR-3, AC-NFR-4, AC-MAGIC-1, AC-MAGIC-2, AC-A11Y-2, AC-RESP-1, AC-NFR-5
- **File scope (allowed):** `apps/web/src/app/(public)/**`, `apps/web/src/app/(app)/ready/**`, `apps/web/src/app/(app)/account/**`, `apps/web/src/features/auth/**`, `apps/web/src/features/account/**`, `apps/web/src/components/shell/**`, `apps/web/src/nav.ts`, `apps/web/messages/el/auth.json`, `apps/web/messages/el/account.json`, `apps/web/messages/el/common.json`, `e2e/lighthouse.mjs`
- **Integration files owned this wave:** apps/web/src/nav.ts (enables `today` and `register`) and apps/web/src/components/shell/** in wave 1; e2e/lighthouse.mjs (created here, with the sign-in page it audits)
- **New dependencies:** `lighthouse` (dev) in `e2e` (current stable versions, installed by the orchestrator before the wave; builders never touch the lockfile)
- **Inputs to read:** SPEC §4.8, §6, §9 (demo marker), §13; prototype `vSignin`, `vReady`, `shell`; README.md "Landing page" and "Onboarding"; shots S-WEB-1, S-WEB-2
- **Done when:** the wave's tests-first tests for these ACs pass; package lint, typecheck and test:unit are green (api cards: test:integration for the card's files too); REPO_MAP updated if the structure changed
- **Interfaces:**
  - produces: routes `/signin`, `/forgot-password`, `/reset-password?token=`, `/ready`, `/account` · post-sign-in rule: first login → `/ready`, otherwise the `next` parameter (same-origin paths only) or `/today` · `AccountMenu` and `MobileMenu` in the shell; `DemoNotice` · `runLighthouse(url: string, options: { port: number }): Promise<{ performance: number; accessibility: number; bestPractices: number }>` (e2e/lighthouse.mjs; also runnable as the gate step, auditing `/signin` with thresholds of 90)
  - consumes: auth wrappers `signIn…` from T-3 · `useMe()…` from T-4 · `AuthGate` from T-4 · `AppShell` from T-4 · `NAV_ITEMS` from T-4 · `useToast()…` from T-4 · `routes.me` from T-3 · `routes.meReadySeen` from T-3 · `routes.config` from T-3 · `routes.practiceSummary` from T-3 · `usePublicConfig()…` from T-4
- **Review focus:** (1) `next` accepts only paths that start with a single `/` (no open redirect to another origin) (2) the browser's Back button after sign-out shows the sign-in page, not cached matter data (3) password managers: `autocomplete` values `username`, `current-password`, `new-password` are set
- **Depends on:** T-4

### T-12 Web: Σήμερα   · size M · wave 1 · agent forge:web-builder · risk normal
- **Goal:** S-WEB-3 a to e: the three sections with counts, scope and grouping toggles, the step row with checkbox, +15′ and +30′, the sticky "Καταγράφηκαν σήμερα" panel, empty states, and the stacked layout with a jump link below 820 px. The pen button and the "Τι έγινε σήμερα;" bar are not rendered until wave 2.
- **ACs covered:** AC-TODAY-1, AC-TODAY-3, AC-TODAY-4, AC-TODAY-5, AC-TODAY-6, AC-TIME-1, AC-ACT-5, AC-MAGIC-1, AC-MAGIC-2, AC-A11Y-2, AC-RESP-1, AC-NFR-3, AC-NFR-4
- **File scope (allowed):** `apps/web/src/app/(app)/today/**`, `apps/web/src/features/today/**`, `apps/web/messages/el/today.json`
- **Integration files owned this wave:** none
- **New dependencies:** none
- **Inputs to read:** SPEC §4.1, §4.2, §4.8; prototype `vToday`, `trow`, `grouped`; tokens `layout.today`, `components.compactButton`; shots S-WEB-3a to 3e at 1440 and 390
- **Done when:** the wave's tests-first tests for these ACs pass; package lint, typecheck and test:unit are green (api cards: test:integration for the card's files too); REPO_MAP updated if the structure changed
- **Interfaces:**
  - produces: route `/today` · `StepRow` (apps/web/src/features/today/StepRow.tsx; props `{ action: TodayAction; showOwner: boolean; showMatter: boolean; extraActions?: ReactNode }`) · `useQuickTime(): UseMutationResult<QuickTimeResponse, ApiError, { actionId: string; minutes: 15 | 30 }>` · `useCompleteStep()` and `useReopenStep()` (apps/web/src/features/today/mutations.ts)
  - consumes: `QueryBoundary` from T-4 · `useToast()…` from T-4 · `useAnnounce()…` from T-4 · `api` from T-4 · `formatMinutes` from T-3 · `routes.today` from T-3 · `routes.actionQuickTime` from T-3 · `routes.actionComplete` from T-3 · `routes.actionReopen` from T-3
- **Review focus:** (1) a second click on +15′ while the first request is still pending does not lose or double minutes (2) the page reloaded just after midnight Athens time shows the new day (the date comes from the API answer, not the browser clock) (3) with no open step in the whole office each section shows its own empty text and the page is not blank
- **Depends on:** T-4

### T-13 Web: Φάκελοι and client card   · size M · wave 1 · agent forge:web-builder · risk normal
- **Goal:** S-WEB-6 a to c and S-WEB-7a: the register with the taxonomy index (a select on small screens), grouping by client or category, last and next step per matter, archived counts and the clients-without-active-matter line; the client card with the status sentence, folder cards, archive ledger and contact margin. The "Νέος πελάτης" and "Νέος φάκελος" buttons are not rendered until wave 2.
- **ACs covered:** AC-REG-1, AC-REG-2, AC-REG-3, AC-CLIENT-1, AC-CLIENT-2, AC-MAGIC-1, AC-A11Y-2, AC-RESP-1, AC-NFR-4
- **File scope (allowed):** `apps/web/src/app/(app)/register/**`, `apps/web/src/app/(app)/clients/**`, `apps/web/src/features/register/**`, `apps/web/src/features/client/**`, `apps/web/messages/el/register.json`, `apps/web/messages/el/client.json`
- **Integration files owned this wave:** none
- **New dependencies:** none
- **Inputs to read:** SPEC §4.7 (register rule), §8 (Dropbox links); prototype `vRegister`, `mline`, `vClient`; tokens `layout.register`; shots S-WEB-6a to 6c, S-WEB-7a
- **Done when:** the wave's tests-first tests for these ACs pass; package lint, typecheck and test:unit are green (api cards: test:integration for the card's files too); REPO_MAP updated if the structure changed
- **Interfaces:**
  - produces: routes `/register` and `/clients/<clientId>` · `ClientCard` composition with a `ClientActions` region and a `ClientDangerZone` region (empty in wave 1; filled by T-20 and T-28)
  - consumes: `QueryBoundary` from T-4 · `Ledger` from T-4 · `api` from T-4 · `dropboxUrl…` from T-3 · `formatDate` from T-3 · `routes.register` from T-3 · `routes.clientCard` from T-3
- **Review focus:** (1) a category filter with no active matter shows the empty text, not a blank column (2) Greek plural forms in the status sentence (1 ενεργός φάκελος, 2 ενεργοί φάκελοι; 1 αρχειοθετημένος) come from ICU plurals in the catalogue (3) a client without email, phone or ΑΦΜ shows dashes, not `null`
- **Depends on:** T-4

### T-14 Web: matter page with timeline and steps (read)   · size M · wave 1 · agent forge:web-builder · risk normal
- **Goal:** S-WEB-8 a and d: the three-column matter page (people, counterparty, time and Dropbox; the timeline spine with year separators; chains with progress, current step and "Πώς" notes; standalone steps), "Σήμανση ως ολοκληρωμένο", the archived label, the not-found state, and the two-column and one-column layouts. The composer, step editing, edit and archive controls arrive in wave 2 inside the sub-folders named below.
- **ACs covered:** AC-MATTER-1, AC-MATTER-3, AC-MATTER-7, AC-A11Y-2, AC-RESP-1, AC-NFR-4
- **File scope (allowed):** `apps/web/src/app/(app)/matters/**`, `apps/web/src/features/matter/**`, `apps/web/messages/el/matter.json`, `apps/web/messages/el/timeline.json`, `apps/web/messages/el/steps.json`
- **Integration files owned this wave:** none
- **New dependencies:** none
- **Inputs to read:** SPEC §4.3, §4.4 (undated steps), §8; prototype `vMatter`, `stepsView`; tokens `layout.matter`; shots S-WEB-8a, S-WEB-8d
- **Done when:** the wave's tests-first tests for these ACs pass; package lint, typecheck and test:unit are green (api cards: test:integration for the card's files too); REPO_MAP updated if the structure changed
- **Interfaces:**
  - produces: route `/matters/<matterId>` · sub-folders with one public component each: `features/matter/header/MatterHeader.tsx`, `features/matter/sidebar/MatterSidebar.tsx`, `features/matter/timeline/MatterTimeline.tsx`, `features/matter/steps/MatterSteps.tsx`; the page file only composes them · `useMatterPage(matterId: string)` and `useTimeline(matterId: string)` (apps/web/src/features/matter/queries.ts) with query keys `["matter", id]` and `["timeline", id]` · `useStepCompletion(matterId: string)` (apps/web/src/features/matter/steps/mutations.ts): complete and reopen from the matter page; deliberately separate from T-12's hooks so the two cards do not depend on each other
  - consumes: `QueryBoundary` from T-4 · `WhoBadge` from T-4 · `api` from T-4 · `formatMinutes` from T-3 · `routes.matterPage` from T-3 · `routes.timeline` from T-3 · `routes.actionComplete` from T-3 · `routes.actionReopen` from T-3
- **Review focus:** (1) a matter with more than 50 events offers "Παλαιότερες εγγραφές" and loads the next page without losing scroll position (2) a matter with no steps and no events shows both empty texts (3) a very long note or title without spaces wraps and does not widen the page at 390 px
- **Depends on:** T-4

## Wave 2 — Daily work: logging, lookup, new client, new matter, step editing

### T-15 Events: create, edit, delete, links, time and rate   · size M · wave 2 · agent forge:api-builder · risk normal
- **Goal:** The composer's backend: one transaction that writes the event, its links, an optional next step and an optional step completion; edit and delete by the creator or an admin; time and rate rules; external authors; archived-matter refusal.
- **ACs covered:** AC-TL-1, AC-TL-2, AC-TL-4, AC-TL-6, AC-TL-8, AC-TL-9, AC-TL-10, AC-TIME-4, AC-TIME-5, AC-LINK-1, AC-LINK-2, AC-AUDIT-10, AC-SEC-7, AC-PERM-5
- **File scope (allowed):** `apps/api/src/modules/events/**`
- **Integration files owned this wave:** none
- **New dependencies:** none
- **Inputs to read:** SPEC §4.3, §4.6, §5.2, §6.1, §7, §8 (links); prototype `saveComposer`, `compForm`
- **Done when:** the wave's tests-first tests for these ACs pass; package lint, typecheck and test:unit are green (api cards: test:integration for the card's files too); REPO_MAP updated if the structure changed
- **Interfaces:**
  - produces: implementations of `routes.eventCreate`, `routes.eventUpdate`, `routes.eventDelete` · `eventsService.deleteEvent(tx, auth: AuthContext, eventId: string, hooks: { beforeDelete?: (tx, eventId: string) => Promise<void> })` · `app.eventDeleteHooks.add(fn: (tx, eventId: string) => Promise<void>)` so the attachments module can remove objects without this card importing it
  - consumes: `actionsRepo.create…` from T-9 · `eventsRepo.insert…` from T-9 · `mattersRepo.assertActive…` from T-8 · `peopleRepo.getById…` from T-8 · `AuditRecorder` from T-5 · `EventLinkInput` from T-3 · `routes.eventCreate` from T-3 · `routes.eventUpdate` from T-3 · `routes.eventDelete` from T-3
- **Review focus:** (1) the step named in `completeActionId` belongs to the same matter and is still open; otherwise 409 and nothing is written (2) an event dated in the past month still gets today's rate snapshot (documented), and editing its date does not change the rate (3) editing an event to an author who is an external associate forces non-billable and rate 0
- **Depends on:** T-9

### T-16 Attachments: storage adapter, upload, download, quota   · size M · wave 2 · agent forge:api-builder · risk high
- **Goal:** The `ObjectStore` with `s3`, `fs` and `off` drivers, multipart upload with content sniffing, size limit, per-event count and per-practice quota, audited streamed download, deletion of objects with their rows, the storage health check, and the seed step that uploads the 10 placeholder files.
- **ACs covered:** AC-FILE-1, AC-FILE-2, AC-FILE-3, AC-FILE-4, AC-FILE-5, AC-FILE-6, AC-FILE-7, AC-FILE-8, AC-FILE-10, AC-SEED-7, AC-TL-10, AC-AUDIT-10
- **File scope (allowed):** `apps/api/src/modules/attachments/**`, `apps/api/src/seed/steps/60-attachments.ts`, `apps/api/src/seed/fixtures/**`
- **Integration files owned this wave:** none
- **New dependencies:** `@fastify/multipart` in `apps/api`, `@aws-sdk/client-s3` in `apps/api`, `file-type` in `apps/api` (current stable versions, installed by the orchestrator before the wave; builders never touch the lockfile)
- **Inputs to read:** SPEC §8, §5.2, ADR-7, ADR-8, ADR-9, §9 (placeholder files); `docker/garage.toml` and `deploy/storage-init.sh` for the S3 settings (read only)
- **Done when:** the wave's tests-first tests for these ACs pass; package lint, typecheck and test:unit are green (api cards: test:integration for the card's files too); REPO_MAP updated if the structure changed
- **Interfaces:**
  - produces: `ObjectStore` `{ put(key: string, body: Buffer, contentType: string): Promise<void>; get(key: string): Promise<Readable>; delete(key: string): Promise<void>; status(): Promise<"ok" | "off" | "error"> }` on `app.storage` (apps/api/src/modules/attachments/storage/) · implementations of `routes.attachmentUpload`, `routes.attachmentDownload`, `routes.attachmentDelete` · `attachmentsService.deleteForEvent(tx, eventId: string)`, registered on `app.eventDeleteHooks`, and `attachmentsService.deleteForClient(tx, practiceId: string, clientId: string): Promise<number>` · `attachmentsRepo.listForClient(db, practiceId: string, clientId: string): Promise<AttachmentRow[]>`
  - consumes: `app.health.register…` from T-5 · `app.eventDeleteHooks.add…` from T-15 · `mattersRepo.assertActive…` from T-8 · `SEED_UPLOADS…` from T-10 · seed step contract from T-10 · `AuditRecorder` from T-5 · `attachments` from T-2 · `routes.attachmentUpload` from T-3 · `routes.attachmentDownload` from T-3 · `routes.attachmentDelete` from T-3
- **Review focus:** (1) the object is written before the row; if the row insert fails the object is removed, and a failed object delete never leaves a row pointing at nothing (2) two uploads racing for the last free megabyte of the quota cannot both succeed (3) a file name of 300 characters or with only control characters is stored under a safe non-empty name
- **Depends on:** T-10, T-15

### T-17 Clients: create, edit, duplicate check; lookup API   · size M · wave 2 · agent forge:api-builder · risk normal
- **Goal:** Create and edit clients with the normalised search column, the possible-duplicate query, and `GET /lookup` with its ranking, limits and empty-query lists.
- **ACs covered:** AC-CLIENT-3, AC-LOOKUP-8, AC-LOOKUP-4, AC-LOOKUP-5, AC-NEWC-1, AC-NEWC-6, AC-AUDIT-10, AC-SEC-7
- **File scope (allowed):** `apps/api/src/modules/clients/**`, `apps/api/src/modules/search/**`
- **Integration files owned this wave:** none
- **New dependencies:** none
- **Inputs to read:** SPEC §4.7 (lookup and duplicate rules), §5.2, §7; prototype `palItems`, `clientSearch`, `dupCheck`, `saveClient`
- **Done when:** the wave's tests-first tests for these ACs pass; package lint, typecheck and test:unit are green (api cards: test:integration for the card's files too); REPO_MAP updated if the structure changed
- **Interfaces:**
  - produces: implementations of `routes.clientCreate`, `routes.clientUpdate`, `routes.clientDuplicates`, `routes.lookup`
  - consumes: `clientsRepo.getById…` from T-8 · `normalizeGreek…` from T-3 · `AuditRecorder` from T-5 · `routes.clientCreate` from T-3 · `routes.clientUpdate` from T-3 · `routes.clientDuplicates` from T-3 · `routes.lookup` from T-3
- **Review focus:** (1) `%` and `_` typed in the lookup are treated as text, not as LIKE wildcards (2) the short name is derived when omitted (last word for a natural person, first word otherwise) and can be overridden (3) a query of one or two characters answers fast and within the result limits
- **Depends on:** T-8

### T-18 Matters: open from template, edit, archive, named dates, chain steps   · size L · wave 2 · agent forge:api-builder · risk high
- **Goal:** Open a matter with a race-free code and server-computed template steps; edit matter details and people; archive and reopen; set named dates with recomputation; replace a chain's open steps with optimistic locking; standalone steps create, edit and delete.
- **ACs covered:** AC-NEWM-5, AC-NEWM-7, AC-NEWM-8, AC-NEWM-10, AC-STEP-6, AC-STEP-7, AC-ACT-3, AC-ACT-4, AC-MATTER-5, AC-MATTER-6, AC-TL-10, AC-AUDIT-10, AC-PERM-5
- **File scope (allowed):** `apps/api/src/modules/matters/**`, `apps/api/src/modules/actions/**`, `packages/shared/src/**`, `packages/api-client/src/**`
- **Integration files owned this wave:** packages/shared/src/** and packages/api-client/src/** in wave 2 (contract owner)
- **New dependencies:** none
- **Inputs to read:** SPEC §4.4, §4.5, §4.6, §5, §6.1, ADR-10, ADR-13; prototype `openMatter`, `nextCode`, `tplSteps`, step handlers `stepmv`, `steprm`, `stepadd`
- **Done when:** the wave's tests-first tests for these ACs pass; package lint, typecheck and test:unit are green (api cards: test:integration for the card's files too); REPO_MAP updated if the structure changed
- **Interfaces:**
  - produces: implementations of `routes.matterNextCode`, `routes.matterOpen`, `routes.matterUpdate`, `routes.matterArchive`, `routes.matterReopen`, `routes.matterAnchorDates`, `routes.chainReplaceSteps`, `routes.actionCreate`, `routes.actionUpdate`, `routes.actionDelete`
  - consumes: `instantiateTemplate…` from T-3 · `addOffset…` from T-3 · `formatMatterCode…` from T-3 · `taxonomyRepo.getTemplate…` from T-8 · `mattersRepo.getById…` from T-8 · `actionsRepo.create…` from T-9 · `AuditRecorder` from T-5 · `matterCounters` from T-2 · `routes.matterNextCode` from T-3 · `routes.matterOpen` from T-3 · `routes.matterUpdate` from T-3 · `routes.matterArchive` from T-3 · `routes.matterReopen` from T-3 · `routes.matterAnchorDates` from T-3 · `routes.chainReplaceSteps` from T-3 · `routes.actionCreate` from T-3 · `routes.actionUpdate` from T-3 · `routes.actionDelete` from T-3
- **Review focus:** (1) the first matter of a new year creates the counter row without a race (insert on conflict, then lock) (2) a `PUT` of steps naming a step id from another chain or a completed step is refused, not silently ignored (3) removing the lead from the people list, or naming an inactive user as owner, is refused with a field error
- **Depends on:** T-8, T-9

### T-19 Web: composer on the matter page and on Σήμερα, files, links, entry edit and delete   · size L · wave 2 · agent forge:web-builder · risk normal
- **Goal:** S-WEB-8 b and c and S-WEB-4 a to d: the inline composer (note, date, from–to, kind, billable, author, file, link, next step with owner, date and Προθεσμία), Ctrl/⌘+Enter, the Σήμερα bar with the matter-picker combobox, the pen button on step rows with "mark this step done", `/today?log=1`, sequential uploads with retry, and edit and delete of entries. The picker lists active matters from `GET /register` in the order of SPEC §4.6.
- **ACs covered:** AC-TL-1, AC-TL-3, AC-TL-5, AC-TL-6, AC-TL-7, AC-TL-11, AC-TL-12, AC-LINK-1, AC-FILE-9, AC-A11Y-3
- **File scope (allowed):** `apps/web/src/features/composer/**`, `apps/web/src/features/matter/timeline/**`, `apps/web/src/features/today/**`, `apps/web/src/app/(app)/today/**`, `apps/web/messages/el/composer.json`, `apps/web/messages/el/timeline.json`, `apps/web/messages/el/today.json`
- **Integration files owned this wave:** none
- **New dependencies:** none
- **Inputs to read:** SPEC §4.6, §8 (limits shown to the user before upload), §5.2; prototype `compForm`, `todayComposer`, `tcItems`, `saveComposer` and the `tc-q` key handling; README.md accessibility notes for the matter picker; shots S-WEB-4a to 4d, S-WEB-8b, 8c
- **Done when:** the wave's tests-first tests for these ACs pass; package lint, typecheck and test:unit are green (api cards: test:integration for the card's files too); REPO_MAP updated if the structure changed
- **Interfaces:**
  - produces: `Composer` (apps/web/src/features/composer/Composer.tsx; props `{ matterId: string; context: "matter" | "today"; completeActionId?: string; onSaved(event: TimelineEvent): void; onCancel(): void }`) · `MatterPicker` combobox (apps/web/src/features/composer/MatterPicker.tsx) · Σήμερα behaviour: `/today?log=1` opens the picker with focus in it
  - consumes: `StepRow` from T-12 · `useTimeline…` from T-14 · `uploadAttachment…` from T-3 · `attachmentDownloadUrl…` from T-3 · `Dialog` from T-4 · `useToast()…` from T-4 · `parseDateInput` from T-3 · `routes.eventCreate` from T-3 · `routes.eventUpdate` from T-3 · `routes.eventDelete` from T-3 · `routes.attachmentDelete` from T-3 · `routes.peopleList` from T-3 · `routes.matterPage` from T-3 · `routes.register` from T-3
- **Review focus:** (1) a file over 20 MB or of a refused type is reported before or after upload with the limit in the message, and the note is never lost (2) closing the composer with text in it asks before discarding; a failed save keeps everything typed (3) double submit (button and Ctrl+Enter together) creates one entry
- **Depends on:** T-12, T-14

### T-20 Web: lookup palette, new client, edit client, header entry points   · size M · wave 2 · agent forge:web-builder · risk normal
- **Goal:** S-WEB-5 a to c and S-WEB-10 a to d, plus S-WEB-7b: the palette with full combobox behaviour and both shortcuts, the header button and the "Νέα εγγραφή" link, the new-client form with duplicate hint and Dropbox suggestion, client editing, the client card's empty state and "Νέος φάκελος" button, and the register's "Νέος πελάτης" and "Νέος φάκελος" buttons.
- **ACs covered:** AC-LOOKUP-1, AC-LOOKUP-2, AC-LOOKUP-3, AC-LOOKUP-4, AC-LOOKUP-5, AC-LOOKUP-6, AC-LOOKUP-7, AC-MAGIC-3, AC-NEWC-1, AC-NEWC-2, AC-NEWC-3, AC-NEWC-4, AC-NEWC-5, AC-NEWC-6, AC-TL-7, AC-A11Y-3, AC-RESP-2
- **File scope (allowed):** `apps/web/src/features/lookup/**`, `apps/web/src/features/new-client/**`, `apps/web/src/features/client/**`, `apps/web/src/features/register/**`, `apps/web/src/app/(app)/clients/**`, `apps/web/src/components/shell/**`, `apps/web/messages/el/lookup.json`, `apps/web/messages/el/newClient.json`, `apps/web/messages/el/client.json`, `apps/web/messages/el/register.json`, `apps/web/messages/el/common.json`
- **Integration files owned this wave:** apps/web/src/components/shell/** in wave 2 (header button, "Νέα εγγραφή" link, global key handler)
- **New dependencies:** none
- **Inputs to read:** SPEC §4.7, §4.6 (header button), §5.2; prototype `palItems`, `palette`, `openPal`, `closePal`, the keydown handler, `vClientNew`, `dupCheck`, `saveClient`; README.md accessibility notes for the palette; tokens `layout.palette`, `components.activeOption`, `components.kbd`; shots S-WEB-5a to 5c, S-WEB-10a to 10d, S-WEB-7b
- **Done when:** the wave's tests-first tests for these ACs pass; package lint, typecheck and test:unit are green (api cards: test:integration for the card's files too); REPO_MAP updated if the structure changed
- **Interfaces:**
  - produces: routes `/clients/new?name=` and the client edit dialog · `LookupPalette` mounted once in the shell; `useLookupShortcuts()` · links consumed by other cards: header "Νέα εγγραφή" → `/today?log=1`; "Νέος φάκελος" → `/matters/new?clientId=<id>`
  - consumes: `AppShell` from T-4 · `ClientCard` composition from T-13 · Σήμερα behaviour: `/today?log=1` from T-19 · routes `/matters/new?clientId=` from T-21 · `normalizeGreek…` from T-3 · `Kbd` from T-4 · `routes.lookup` from T-3 · `routes.clientCreate` from T-3 · `routes.clientUpdate` from T-3 · `routes.clientDuplicates` from T-3 · `routes.clientCard` from T-3
- **Review focus:** (1) typing fast: answers that arrive out of order never replace the list for the latest query (2) the palette opened while a dialog or the composer is open does not trap two focus scopes; Escape closes only the palette (3) on an IME or dead-key keystroke (Greek tonos) `/` and Enter are not triggered by composition events
- **Depends on:** T-11, T-13, T-19, T-21

### T-21 Web: new matter from the taxonomy, step editing, named dates, matter edit and archive   · size L · wave 2 · agent forge:web-builder · risk normal
- **Goal:** S-WEB-11 a to c and S-WEB-12 a to c: category radio index, template choice, named-date fields, the sticky live preview built with `instantiateTemplate`, opening the matter into edit mode under the notice, the editable step list (text, owner, date, Προθεσμία, move, remove with undo, add) saved with one PUT, "Ημερομηνίες αναφοράς" on the matter page, "Προσθήκη βήματος", and the matter's edit, archive and reopen controls.
- **ACs covered:** AC-NEWM-1, AC-NEWM-2, AC-NEWM-3, AC-NEWM-4, AC-NEWM-6, AC-NEWM-9, AC-NEWM-11, AC-MAGIC-4, AC-STEP-1, AC-STEP-2, AC-STEP-3, AC-STEP-4, AC-STEP-5, AC-STEP-8, AC-STEP-9, AC-ACT-3, AC-MATTER-6, AC-A11Y-3, AC-RESP-2
- **File scope (allowed):** `apps/web/src/app/(app)/matters/new/**`, `apps/web/src/features/new-matter/**`, `apps/web/src/features/matter/steps/**`, `apps/web/src/features/matter/sidebar/**`, `apps/web/src/features/matter/header/**`, `apps/web/messages/el/newMatter.json`, `apps/web/messages/el/steps.json`, `apps/web/messages/el/matter.json`
- **Integration files owned this wave:** none
- **New dependencies:** none
- **Inputs to read:** SPEC §4.4, §4.5, §4.6, ADR-10, ADR-13; prototype `vMatterNew`, `openMatter`, `stepsEdit` and the handlers `stepmv`, `steprm`, `stepundo`, `stepadd`, `editdone`; README.md "Step editing" accessibility notes; tokens `layout.newMatter`; shots S-WEB-11a to 11c, S-WEB-12a to 12c
- **Done when:** the wave's tests-first tests for these ACs pass; package lint, typecheck and test:unit are green (api cards: test:integration for the card's files too); REPO_MAP updated if the structure changed
- **Interfaces:**
  - produces: routes `/matters/new?clientId=` and the matter page parameter `?opened=1` (shows the notice and starts in edit mode) · `StepEditor` (apps/web/src/features/matter/steps/StepEditor.tsx)
  - consumes: `instantiateTemplate…` from T-3 · `moveStep…` from T-3 · `rollToWorkingDay…` from T-3 · `useMatterPage…` from T-14 · `useAnnounce()…` from T-4 · `Notice` from T-4 · `DateInput` from T-4 · `routes.categoriesList` from T-3 · `routes.templatesList` from T-3 · `routes.clientsList` from T-3 · `routes.peopleList` from T-3 · `routes.matterNextCode` from T-3 · `routes.matterOpen` from T-3 · `routes.matterUpdate` from T-3 · `routes.matterArchive` from T-3 · `routes.matterReopen` from T-3 · `routes.matterAnchorDates` from T-3 · `routes.chainReplaceSteps` from T-3 · `routes.actionCreate` from T-3
- **Review focus:** (1) leaving edit mode or the page with unsaved step changes asks first; a 409 on save keeps the user's draft visible next to the reloaded steps (2) the preview's code can be taken by a colleague before saving: the page shows the code the server returned, not the previewed one (3) a category whose only template is archived behaves like a category without a template
- **Depends on:** T-14

## Wave 3 — Office and compliance: calendar with iCal feed, finance, administration, GDPR, legal pages, production wiring

### T-22 Calendar and finance API   · size M · wave 3 · agent forge:api-builder · risk normal
- **Goal:** `GET /calendar` for a date range; the computed finance statement (billable time per client and month, non-billable time, receipts per month, outstanding amount); recorded invoices and payments with derived status.
- **ACs covered:** AC-CAL-6, AC-FIN-1, AC-FIN-2, AC-FIN-3, AC-FIN-4, AC-FIN-5, AC-FIN-6, AC-FIN-9, AC-PERM-2, AC-PERM-4, AC-AUDIT-11
- **File scope (allowed):** `apps/api/src/modules/calendar/**`, `apps/api/src/modules/finance/**`
- **Integration files owned this wave:** none
- **New dependencies:** none
- **Inputs to read:** SPEC §3.1 (invoice status), §4.3 (amounts), §5, §9 (expected seed figures), ADR-12; prototype `vCalendar`, `vFinance`
- **Done when:** the wave's tests-first tests for these ACs pass; package lint, typecheck and test:unit are green (api cards: test:integration for the card's files too); REPO_MAP updated if the structure changed
- **Interfaces:**
  - produces: implementations of `routes.calendar`, `routes.financeStatement`, `routes.invoicesList`, `routes.invoiceRecord`, `routes.invoiceDelete`, `routes.paymentRecord`, `routes.paymentDelete` · `financeRepo.listForClient(db, practiceId: string, clientId: string): Promise<{ invoices: InvoiceRow[]; payments: PaymentRow[] }>` and `financeRepo.deleteForClient(tx, practiceId: string, clientId: string): Promise<number>`
  - consumes: `eventAmountCents…` from T-3 · `Clock` from T-5 · `AuditRecorder` from T-5 · `invoices` from T-2 · `clientsRepo.getById…` from T-8 · `routes.calendar` from T-3 · `routes.financeStatement` from T-3 · `routes.invoicesList` from T-3 · `routes.invoiceRecord` from T-3 · `routes.invoiceDelete` from T-3 · `routes.paymentRecord` from T-3 · `routes.paymentDelete` from T-3
- **Review focus:** (1) month boundaries are Athens civil months: an event on the 1st at 00:30 belongs to the new month (2) rounding: the statement total equals the sum of the rounded event amounts, not a rounded sum of raw values (3) two payments posted at once cannot together exceed the gross amount
- **Depends on:** T-9

### T-23 Admin API: categories, templates, users, external associates   · size M · wave 3 · agent forge:api-builder · risk high
- **Goal:** Admin-only writes: categories (create, rename, archive), templates with steps and named dates (create, replace, review, archive), users (invite with or without mail, edit, rate, admin flag, deactivate, resend invitation), external associates, and the single last-admin guard that every route which can take an admin away must call.
- **ACs covered:** AC-ADMIN-2, AC-ADMIN-3, AC-ADMIN-4, AC-ADMIN-5, AC-ADMIN-6, AC-ADMIN-7, AC-ADMIN-8, AC-ADMIN-9, AC-ADMIN-10, AC-PERM-2, AC-PERM-4, AC-ADMIN-13, AC-AUDIT-11
- **File scope (allowed):** `apps/api/src/modules/taxonomy/**`, `apps/api/src/modules/people/**`, `packages/shared/src/**`, `packages/api-client/src/**`
- **Integration files owned this wave:** packages/shared/src/** and packages/api-client/src/** in wave 3 (contract owner)
- **New dependencies:** none
- **Inputs to read:** SPEC §4.4 (review mark), §5.2, §6 (invitation, mail disabled), §6.1, §7; prototype `vSettings`
- **Done when:** the wave's tests-first tests for these ACs pass; package lint, typecheck and test:unit are green (api cards: test:integration for the card's files too); REPO_MAP updated if the structure changed
- **Interfaces:**
  - produces: implementations of `routes.categoryCreate`, `routes.categoryUpdate`, `routes.templateCreate`, `routes.templateSave`, `routes.templateReview`, `routes.templateArchive`, `routes.usersList`, `routes.userInvite`, `routes.userUpdate`, `routes.userResendInvite`, `routes.externalCreate`, `routes.externalUpdate` · `peopleService.assertNotLastAdmin(tx, practiceId: string, personId: string): Promise<void>` (apps/api/src/modules/people/service.ts): locks the admin rows and throws 409 `people.last-admin` when the change would leave no active admin; called by the user-update route of this card and by the user-removal route of T-24
  - consumes: `AuthAdmin` from T-6 · `Mailer` from T-6 · `peopleRepo.getById…` from T-8 · `taxonomyRepo.getTemplate…` from T-8 · `AuditRecorder` from T-5 · `routes.categoryCreate` from T-3 · `routes.categoryUpdate` from T-3 · `routes.templateCreate` from T-3 · `routes.templateSave` from T-3 · `routes.templateReview` from T-3 · `routes.templateArchive` from T-3 · `routes.usersList` from T-3 · `routes.userInvite` from T-3 · `routes.userUpdate` from T-3 · `routes.userResendInvite` from T-3 · `routes.externalCreate` from T-3 · `routes.externalUpdate` from T-3
- **Review focus:** (1) two admins demoting each other at the same moment cannot leave the practice without an admin (row lock in `assertNotLastAdmin`) (2) inviting an email that already belongs to a user, active or removed, answers 409 without revealing more; with mail disabled the answer is 201 with `inviteSent: false` and no mail is attempted (3) replacing a template's steps never touches matters already opened from it
- **Depends on:** T-6, T-8

### T-24 GDPR API: client export, client deletion, own-data export, user removal   · size M · wave 3 · agent forge:api-builder · risk high
- **Goal:** The streamed ZIP export of one client, the confirmed deletion of one client with its files, invoices and payments, `GET /me/export`, and the removal of a staff user's credentials, sessions and calendar feed, which calls the last-admin guard of T-23 in the same transaction.
- **ACs covered:** AC-GDPR-1, AC-GDPR-2, AC-GDPR-3, AC-GDPR-4, AC-GDPR-5, AC-GDPR-6, AC-GDPR-9, AC-ADMIN-12, AC-PERM-2, AC-PERM-4, AC-ADMIN-9, AC-AUDIT-11
- **File scope (allowed):** `apps/api/src/modules/privacy/**`
- **Integration files owned this wave:** none
- **New dependencies:** `archiver` in `apps/api`, `@types/archiver` (dev) in `apps/api`, `adm-zip` (dev) in `apps/api` (current stable versions, installed by the orchestrator before the wave; builders never touch the lockfile)
- **Inputs to read:** SPEC §5.1 (export limit), §7 (what stays in the audit log), §8 (deletion), §11.2
- **Done when:** the wave's tests-first tests for these ACs pass; package lint, typecheck and test:unit are green (api cards: test:integration for the card's files too); REPO_MAP updated if the structure changed
- **Interfaces:**
  - produces: implementations of `routes.clientExport`, `routes.clientDelete`, `routes.meExport`, `routes.userRemove`
  - consumes: `attachmentsService.deleteForClient…` from T-16 · `attachmentsRepo.listForClient…` from T-16 · `ObjectStore` from T-16 · `financeRepo.listForClient…` from T-22 · `financeRepo.deleteForClient…` from T-22 · `auditRepo.listForClient…` from T-7 · `auditRepo.listForActor…` from T-7 · `AuthAdmin` from T-6 · `peopleService.assertNotLastAdmin…` from T-23 · `clientsRepo.getById…` from T-8 · `calendarFeeds` from T-2 · rate-limit helper `limit…` from T-5 · `AuditRecorder` from T-5 · `routes.clientExport` from T-3 · `routes.clientDelete` from T-3 · `routes.meExport` from T-3 · `routes.userRemove` from T-3
- **Review focus:** (1) `DELETE /users/:personId` calls `assertNotLastAdmin` before anything is deleted, so the last admin cannot remove herself by this route either; deletion order for a client: rows in one transaction, objects after commit, a failed object delete is logged with the key and retried (2) file names inside the ZIP are made unique and safe (two attachments named alike; names with slashes) (3) the export of a client with no matters and no files is still a valid ZIP
- **Depends on:** T-6, T-7, T-16, T-22, T-23

### T-25 Web: Ημερολόγιο (month and week) and the iCal subscription panel   · size M · wave 3 · agent forge:web-builder · risk high
- **Goal:** S-WEB-13 a and b and S-WEB-14: the month grid with roving tabindex and arrow keys, month navigation and "Σήμερα", the live agenda of the selected day built from `StepRow` (so +15′ and +30′ work), the week view, and all five navigation items enabled. Also S-WEB-23: the "Συνδρομή iCal" panel, which creates, shows once, regenerates and revokes the user's feed URL.
- **ACs covered:** AC-CAL-1, AC-CAL-2, AC-CAL-3, AC-CAL-4, AC-CAL-5, AC-NAV-3, AC-A11Y-4, AC-RESP-3, AC-ICAL-7
- **File scope (allowed):** `apps/web/src/app/(app)/calendar/**`, `apps/web/src/features/calendar/**`, `apps/web/src/nav.ts`, `apps/web/messages/el/calendar.json`
- **Integration files owned this wave:** apps/web/src/nav.ts in wave 3 (enables `calendar`, `finance`, `settings`)
- **New dependencies:** none
- **Inputs to read:** SPEC §4.10 (feed rules and the panel's warning text), §13 (S-WEB-23), ADR-21; prototype `vCalendar` and the `.mcal` key handling; README.md accessibility notes for the mini-month; tokens `components.focus.calendarDay`; shots S-WEB-13a, 13b, S-WEB-14
- **Done when:** the wave's tests-first tests for these ACs pass; package lint, typecheck and test:unit are green (api cards: test:integration for the card's files too); REPO_MAP updated if the structure changed
- **Interfaces:**
  - produces: route `/calendar`
  - consumes: `StepRow` from T-12 · `useQuickTime()…` from T-12 · `NAV_ITEMS` from T-4 · `QueryBoundary` from T-4 · `formatDateLong` from T-3 · `routes.calendar` from T-3 · `routes.calendarFeedStatus` from T-3 · `routes.calendarFeedCreate` from T-3 · `routes.calendarFeedRevoke` from T-3 · `Dialog` from T-4
- **Review focus:** (1) arrow keys across a month edge load the neighbouring month and keep focus on the new day; months that span 6 weeks render complete (2) the feed URL lives only in component state: it is not written to the query cache, to storage or to the address bar, and it is gone after a reload (3) days with many steps show a count, not an overflowing list, and the text alternative carries the same information
- **Depends on:** T-12, T-30

### T-26 Web: Οικονομικά   · size M · wave 3 · agent forge:web-builder · risk normal
- **Goal:** S-WEB-15 a and b: the statement sentence, the billable ledger per client and month with totals, the recorded-invoices ledger, receipts per month with bars, the record-invoice form with Greek money input, and "Καταγραφή είσπραξης" on an invoice row.
- **ACs covered:** AC-FIN-1, AC-FIN-3, AC-FIN-7, AC-FIN-8, AC-FIN-10, AC-A11Y-4, AC-RESP-3
- **File scope (allowed):** `apps/web/src/app/(app)/finance/**`, `apps/web/src/features/finance/**`, `apps/web/messages/el/finance.json`
- **Integration files owned this wave:** none
- **New dependencies:** none
- **Inputs to read:** SPEC §3.1, §4.3, §9 (computed figures), fixed decision 6 (recorded, never issued); prototype `vFinance`; shots S-WEB-15a, 15b
- **Done when:** the wave's tests-first tests for these ACs pass; package lint, typecheck and test:unit are green (api cards: test:integration for the card's files too); REPO_MAP updated if the structure changed
- **Interfaces:**
  - produces: route `/finance`
  - consumes: `Ledger` from T-4 · `QueryBoundary` from T-4 · `parseMoneyInput` from T-3 · `formatMoney` from T-3 · `formatHours` from T-3 · `routes.financeStatement` from T-3 · `routes.invoicesList` from T-3 · `routes.invoiceRecord` from T-3 · `routes.paymentRecord` from T-3 · `routes.clientsList` from T-3
- **Review focus:** (1) a practice with no events and no invoices shows zeros and empty ledgers with their texts, not NaN (2) the receipts bars have a text value each; colour and length are not the only cue (3) wide ledgers scroll inside their container at 390 px and keep the client column visible
- **Depends on:** T-4

### T-27 Web: Ευρετήριο και ρυθμίσεις   · size L · wave 3 · agent forge:web-builder · risk normal
- **Goal:** S-WEB-16 a to c and S-WEB-19: tabs for categories, templates (with step, timing, owner, named-date and deadline editing, and the review mark), users and rates with invitations, external associates, and the admin-only access log with filters. Non-admins get the same tabs read-only without the access log.
- **ACs covered:** AC-ADMIN-1, AC-ADMIN-3, AC-ADMIN-7, AC-ADMIN-10, AC-ADMIN-11, AC-A11Y-4, AC-RESP-3
- **File scope (allowed):** `apps/web/src/app/(app)/settings/**`, `apps/web/src/features/settings/**`, `apps/web/messages/el/settings.json`
- **Integration files owned this wave:** none
- **New dependencies:** none
- **Inputs to read:** SPEC §4.4, §6, §6.1, §7 (viewer); prototype `vSettings`; shots S-WEB-16a to 16c
- **Done when:** the wave's tests-first tests for these ACs pass; package lint, typecheck and test:unit are green (api cards: test:integration for the card's files too); REPO_MAP updated if the structure changed
- **Interfaces:**
  - produces: route `/settings` with tabs `?tab=categories|templates|users|audit`
  - consumes: `useMe()…` from T-4 · `Dialog` from T-4 · `Ledger` from T-4 · `moveStep…` from T-3 · `routes.categoriesList` from T-3 · `routes.templatesList` from T-3 · `routes.categoryCreate` from T-3 · `routes.categoryUpdate` from T-3 · `routes.templateCreate` from T-3 · `routes.templateSave` from T-3 · `routes.templateReview` from T-3 · `routes.templateArchive` from T-3 · `routes.usersList` from T-3 · `routes.userInvite` from T-3 · `routes.userUpdate` from T-3 · `routes.userResendInvite` from T-3 · `routes.externalCreate` from T-3 · `routes.externalUpdate` from T-3 · `routes.peopleList` from T-3 · `routes.auditList` from T-3 · `routes.clientsList` from T-3
- **Review focus:** (1) after an invitation with mail disabled the dialog says that no email was sent and how the first password is set (SPEC §6); it does not pretend the invitation went out (2) the tablist uses `role="tab"` with arrow keys and `aria-selected` only (the prototype also set `aria-pressed`, which is wrong) (3) editing a reviewed template warns that the review mark will be cleared
- **Depends on:** T-4

### T-28 Web: client data controls, my data, legal pages   · size M · wave 3 · agent forge:web-builder · risk high
- **Goal:** S-WEB-22, S-WEB-20 and the rest of S-WEB-17: "Διαχείριση δεδομένων" on the client card for admins (export download, deletion dialog with typed name and counts), "Λήψη των δεδομένων μου" on the account page, and the three Greek legal pages linked from the sign-in footer and the account page.
- **ACs covered:** AC-GDPR-7, AC-GDPR-8, AC-LEGAL-1, AC-LEGAL-2, AC-A11Y-4
- **File scope (allowed):** `apps/web/src/app/(public)/legal/**`, `apps/web/src/app/(public)/layout.tsx`, `apps/web/src/features/privacy/**`, `apps/web/src/features/client/**`, `apps/web/src/features/account/**`, `apps/web/src/app/(app)/account/**`, `apps/web/messages/el/privacy.json`, `apps/web/messages/el/legal.json`, `apps/web/messages/el/client.json`, `apps/web/messages/el/account.json`
- **Integration files owned this wave:** none
- **New dependencies:** none
- **Inputs to read:** SPEC §11.1 to §11.3 (what the privacy and cookie pages must state), §13; DEFINE.md "Compliance"
- **Done when:** the wave's tests-first tests for these ACs pass; package lint, typecheck and test:unit are green (api cards: test:integration for the card's files too); REPO_MAP updated if the structure changed
- **Interfaces:**
  - produces: routes `/legal/terms`, `/legal/privacy`, `/legal/cookies` · `ClientDangerZone` content on the client card
  - consumes: `ClientCard` composition from T-13 · `clientExportUrl…` from T-3 · `Dialog` from T-4 · `useMe()…` from T-4 · `routes.clientDelete` from T-3 · `routes.clientCard` from T-3 · `routes.meExport` from T-3
- **Review focus:** (1) the name comparison is exact, including dots and case ("Ι.Κ.Ε."), and pasting with a trailing space is trimmed (2) after deletion the user lands on Φάκελοι and cached queries of that client are dropped (3) the legal pages state only what the build does (no analytics, one cookie) and carry a visible date and version
- **Depends on:** T-11, T-13

### T-29 Production wiring and operations documents   · size M · wave 3 · agent forge:api-builder · risk normal
- **Goal:** Every environment variable of SPEC §17 passed to the api service in `compose.prod.yml` and documented in `deploy/.env.example`; a fixed compose network range for `TRUST_PROXY`; a Caddy access-log filter that keeps the token segment of `/ical/…` URIs out of the log; the `storage` profile documented as required; seed and set-password commands for the container; README and `docs/` with the deployment notes (same-site domains), the pre-production checklist of SPEC §11.4, a DPA template and the subprocessor list. The backup restore drill (AC-OPS-2) is deferred by ruling and is not part of this card.
- **ACs covered:** AC-OPS-1
- **File scope (allowed):** `docker/**`, `deploy/**`, `.github/**`, `docs/**`, `.env.example`, `README.md`
- **Integration files owned this wave:** docker/compose.prod.yml, deploy/.env.example, README.md in wave 3
- **New dependencies:** none
- **Inputs to read:** SPEC §2.2, §2.4, §8, §11.4, §17; stack-web-docker skill (compose rules: each service gets only the variables it needs; images pinned); existing `docker/` and `deploy/` scripts
- **Done when:** the wave's tests-first tests for these ACs pass; package lint, typecheck and test:unit are green (api cards: test:integration for the card's files too); REPO_MAP updated if the structure changed
- **Interfaces:**
  - produces: `docker/compose.prod.yml` api environment complete for SPEC §17 · `docs/deploy.md`, `docs/pre-production-checklist.md`, `docs/dpa-template.md`, `docs/subprocessors.md`
  - consumes: `app.config: Env` from T-5 · CLI `apps/api/src/seed.ts` from T-10 · CLI `apps/api/src/cli/set-password.ts` from T-6
- **Review focus:** (1) `deploy/smoke-local.sh` still boots from `.env.example` alone (storage `off`, mail off) and the placeholder-secret refusal is not bypassed (2) no secret value is written into any committed file; `SEED_USER_PASSWORD` is documented as set-then-remove; the runtime image contains `dist/seed.js`, the seed fixtures and `dist/cli/` (3) the Caddy log filter is verified against the pinned Caddy version's syntax and a sample request, not assumed
- **Depends on:** T-16

### T-30 iCal feed API: token, feed, revocation   · size M · wave 3 · agent forge:api-builder · risk high
- **Goal:** The per-user calendar feed of SPEC §4.10: create or regenerate a feed (token shown once, SHA-256 hash stored), status, revocation, and the public `GET /ical/:token/nomodesk.ics` that answers 404 for anything unknown, revoked or belonging to an inactive person; RFC 5545 output with the owner's dated open steps and the office's open deadline steps and nothing else; limits of 60 fetches per hour per token and 30 unknown-token requests per hour per IP; the `:token` parameter typed as a plain string so that a malformed token gets the same 404; an audit row for every creation, revocation and fetch.
- **ACs covered:** AC-ICAL-1, AC-ICAL-2, AC-ICAL-3, AC-ICAL-4, AC-ICAL-5, AC-ICAL-6, AC-PERM-4
- **File scope (allowed):** `apps/api/src/modules/ical/**`
- **Integration files owned this wave:** none
- **New dependencies:** none
- **Inputs to read:** SPEC §3 (`calendar_feeds`), §4.10, §5 (routes, limits), §7, ADR-21; RFC 5545 sections 3.1 (folding), 3.3.11 (text escaping), 3.6.1 (VEVENT)
- **Done when:** the wave's tests-first tests for these ACs pass; package lint, typecheck and test:unit are green (api cards: test:integration for the card's files too); REPO_MAP updated if the structure changed
- **Interfaces:**
  - produces: implementations of `routes.calendarFeedStatus`, `routes.calendarFeedCreate`, `routes.calendarFeedRevoke`, `routes.calendarFeedIcs` · `buildIcs(input: { events: IcsEvent[]; generatedAt: Date; webUrl: string }): string` (apps/api/src/modules/ical/ics.ts), a pure function
  - consumes: `calendarFeeds` from T-2 · `actions` from T-2 · `defineRoute…` from T-5 · `AuthContext` from T-5 · `AuditRecorder` from T-5 · `Clock` from T-5 · rate-limit helper `limit…` from T-5 · `routes.calendarFeedStatus` from T-3 · `routes.calendarFeedCreate` from T-3 · `routes.calendarFeedRevoke` from T-3 · `routes.calendarFeedIcs` from T-3 · `matters` from T-2 · `people` from T-2 · `PUBLIC_WEB_URL` from T-5
- **Review focus:** (1) the token is generated with `crypto.randomBytes(32)`, compared only through its hash, returned once, and absent from logs, audit rows, error bodies and the response of the status route (2) a step title containing commas, semicolons, backslashes, line breaks or emoji produces a valid, correctly folded SUMMARY (folding counts octets, not characters, and never splits a UTF-8 sequence) (3) the 404 for a revoked token and for an unknown token are indistinguishable in body, headers and timing class; a feed with zero events is still a valid VCALENDAR
- **Depends on:** T-5

## cards.json schema
```json
[
  { "id": "T-12", "title": "…", "wave": 1, "agent": "web-builder",
    "size": "M", "risk": "normal", "scope": ["apps/web/src/features/today/**"],
    "acs": ["AC-TODAY-1"],
    "deps": [{ "pkg": "zod", "in": "packages/shared", "dev": false }],
    "dependsOn": ["T-4"],
    "interfaces": { "produces": ["…"], "consumes": ["… from T-4"] },
    "reviewFocus": ["…"] }
]
```
