# REPO MAP — Nomodesk (planned structure, G3)
> One line per directory. Orient here instead of reading the tree; update when the structure changes.
> Product truth: `.forge/spec/SPEC.md`, `ACCEPTANCE.md`, `TASKS.md`, `cards.json`. Card ids in brackets show who creates the directory.

## Root
- `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`, `eslint.config.mjs`, `.env.example`, `README.md` — workspace, scripts (`dev`, `build`, `lint`, `typecheck`, `test:unit`, `test:integration`, `db:migrate`, `db:seed`), all environment variables, quickstart [T-1]
- `forge.gate.json`, `scripts/` — gate runner, AC trace, no-skip check (Forge scaffold; do not edit in cards)
- `.forge/` — brief, research, design, spec, state, gate logs (not shipped)
- `.github/workflows/` — CI, release, deploy, visual baselines (Forge scaffold; CI mode is off)

## apps/api — Fastify API (`@nomodesk/api`)
- `apps/api/drizzle/` — SQL migrations and drizzle journal; one initial migration for the whole v1 schema [T-2]
- `apps/api/src/app.ts`, `server.ts` — `buildApp()` factory and the listening entrypoint [T-5]
- `apps/api/src/config/` — zod environment schema, production refusals [T-5]
- `apps/api/src/plugins/` — helmet, CORS, Origin check, body limit, rate limit, error handler, default-deny auth hook, swagger, jobs (pg-boss), health registry [T-5]
- `apps/api/src/lib/` — clock, problem and AppError, `defineRoute`, audit recorder interface, pagination helpers [T-5]
- `apps/api/src/db/` — `client.ts` (pool, `withTransaction`) [T-5]; `schema/` Drizzle tables including `calendar_feeds`, `migrate.ts` [T-2]
- `apps/api/src/migrate.ts`, `seed.ts` — CLI entrypoints built to `dist/migrate.js`, `dist/seed.js` [T-2, T-10]
- `apps/api/src/cli/` — operator commands (`set-password`) [T-6]
- `apps/api/src/modules/system/` — `/health`, `/config` [T-5]
- `apps/api/src/modules/auth/` — Better Auth behind a six-path allow-list, session resolver (12 h idle, 7 days absolute), `/me`, `AuthAdmin`, cleanup job [T-6]
- `apps/api/src/modules/mail/` — mailer, capturing transport, Greek templates in `templates/el/` [T-6]
- `apps/api/src/modules/audit/` — Postgres recorder, `GET /audit`, retention job [T-7]
- `apps/api/src/modules/people/` — users and external associates: list [T-8], admin writes and the last-admin guard `assertNotLastAdmin` [T-23]
- `apps/api/src/modules/taxonomy/` — categories and procedure templates: lists [T-8], admin writes [T-23]
- `apps/api/src/modules/practice/` — practice summary for the ready screen [T-8]
- `apps/api/src/modules/clients/` — client list and card, read model [T-8; order, business date, lead name T-31]
- `apps/api/src/modules/clients-write/` — create, edit, duplicates, its own `routes.ts` [T-17; SPEC ADR-23]
- `apps/api/src/modules/matters/` — register and matter page, read model [T-8; order, due counts, chain length T-31]
- `apps/api/src/modules/matters-write/` — open, edit, archive, named dates, its own `routes.ts` [T-18; SPEC ADR-23]
- `apps/api/src/modules/actions/` — steps: complete, reopen, quick time [T-9]; chain replace, standalone steps [T-18]
- `apps/api/src/modules/today/` — `GET /today` [T-9]
- `apps/api/src/modules/events/` — timeline read [T-9]; create, edit, delete, links [T-15]
- `apps/api/src/modules/attachments/` — upload, download, delete, quota; `storage/` holds the `s3`, `fs` and `off` drivers [T-16]
- `apps/api/src/modules/search/` — `GET /lookup` [T-17]
- `apps/api/src/modules/calendar/` — `GET /calendar` [T-22]
- `apps/api/src/modules/ical/` — per-user calendar feed: token create, status, revoke, public `.ics` route, `buildIcs` [T-30]
- `apps/api/src/modules/finance/` — statement, recorded invoices, payments [T-22]
- `apps/api/src/modules/privacy/` — client export and deletion, own-data export, user removal [T-24]
- `apps/api/src/seed/` — seed runner; `data/` prototype data as typed constants; `steps/` ordered seed steps; `fixtures/` placeholder PDF and DOCX [T-10, T-16]
- `apps/api/test/setup/`, `test/helpers/` — per-worker schema setup, `createTestApp`, fake session and audit helpers [T-5]
- `apps/api/test/ac/` — tests-first files with AC ids (`*.test.ts` unit, `*.int.test.ts` integration); test-engineer only

## apps/web — Next.js standalone (`@nomodesk/web`)
- `apps/web/messages/el/` — one JSON file per namespace: common, errors, auth, account, today, register, client, matter, timeline, steps, composer, lookup, newClient, newMatter, calendar, finance, settings, privacy, legal [T-4 creates all; feature cards fill their own]
- `apps/web/src/app/` — root layout, `not-found.tsx`, `error.tsx`, `global-error.tsx`, `healthz/route.ts` (web liveness, 200 without a session) [T-4]
- `apps/web/src/app/(public)/` — `signin`, `forgot-password`, `reset-password` [T-11]; `legal/terms`, `legal/privacy`, `legal/cookies` [T-28]
- `apps/web/src/app/(app)/` — signed-in layout with `AuthGate` and `AppShell` [T-4]
- `apps/web/src/app/(app)/ready/`, `account/` — first-login screen, account page [T-11]
- `apps/web/src/app/(app)/today/` — Σήμερα [T-12; composer mounting T-19]
- `apps/web/src/app/(app)/register/` — Φάκελοι [T-13]
- `apps/web/src/app/(app)/clients/` — `[clientId]` client card [T-13]; `new` [T-20]
- `apps/web/src/app/(app)/matters/` — `[matterId]` matter page [T-14]; `new` [T-21]
- `apps/web/src/app/(app)/calendar/`, `finance/`, `settings/` — wave 3 screens [T-25, T-26, T-27]
- `apps/web/src/components/ui/` — primitives from the tokens: Button, Field, inputs, ToggleGroup, SectionHead, Ledger, Notice, EmptyState, ErrorState, Skeleton, Dialog, Kbd, WhoBadge [T-4]
- `apps/web/src/components/shell/` — AppShell, header navigation, toast and live region [T-4]; account menu, mobile menu, demo notice [T-11]; practice name beside the mark in `AppShell` [T-32]; lookup trigger, "Νέα εγγραφή" link in `HeaderEnd` and `entry/` [T-20]
- `apps/web/src/features/auth/`, `account/` — sign-in, recovery, change password [T-11]; my-data download [T-28]
- `apps/web/src/features/today/` — sections, `StepRow`, quick-time and completion hooks, logged-today panel [T-12]
- `apps/web/src/features/register/`, `client/` — register index and lines, client card [T-13]; buttons, empty state, edit [T-20]; data controls [T-28]
- `apps/web/src/features/matter/` — `header/`, `sidebar/`, `timeline/`, `steps/`, one public component each [T-14]; timeline entry actions [T-19]; step editor, named dates, edit and archive [T-21]
- `apps/web/src/features/composer/` — `Composer`, `MatterPicker`, uploads with retry [T-19]
- `apps/web/src/features/lookup/`, `new-client/` — palette and shortcuts, new-client form [T-20]
- `apps/web/src/features/new-matter/` — category index, template choice, live preview [T-21]
- `apps/web/src/features/calendar/`, `finance/`, `settings/`, `privacy/` — wave 3 features; `calendar/` also holds the iCal subscription panel [T-25, T-26, T-27, T-28]
- `apps/web/src/lib/` — `api` client instance, `usePublicConfig` (demo and mail flags from `GET /config`), query client, keyboard helpers [T-4]; `people.ts`, the one module that owns the people list query [T-32]
- `apps/web/src/i18n/` — next-intl request config and the namespace index [T-4]
- `apps/web/src/proxy.ts` — nonce CSP (Next 16 renamed middleware.ts to proxy.ts); the policy itself is the pure function in `src/lib/csp.ts` [T-4]
- `apps/web/src/nav.ts` — navigation registry and enabled items (integration file: T-4, then T-11, then T-25)
- `apps/web/test/setup/` — jsdom, Testing Library and MSW setup [T-4]
- `apps/web/test/ac/` — tests-first component tests with AC ids; test-engineer only

## packages
- `packages/shared/src/` — zod schemas per domain (`common`, `auth`, `people`, `taxonomy`, `clients`, `matters`, `actions`, `events`, `attachments`, `search`, `calendar`, `finance`, `admin`, `audit`, `privacy`, `problem`), `routes.ts` route table, `index.ts` [T-3; contract owner per wave: T-8, T-31, T-23]
- `packages/shared/src/domain/` — pure rules: dates and working days, template instantiation, step moves, Greek normalisation, matter codes, money, formatters, links [T-3]
- `packages/shared/test/ac/` — tests-first unit tests; test-engineer only
- `packages/api-client/src/` — typed fetch client derived from the route table, `ApiError`, auth wrappers, upload and download helpers [T-3]
- `packages/ui-tokens/` — `tokens.json` (copy of the design tokens of record), build script, generated CSS variables and Tailwind theme, light only [T-4]
- `packages/repo-checks/` — repository-level static tests: README scripts, Greek literals outside the catalogue, compose environment coverage [T-1; tests by the test-engineer in `test/`]
- `packages/repo-checks/src/dev.mjs` — launcher behind the root `pnpm dev` script: runs `turbo run dev`, forwards stop signals as SIGTERM, force-kills the whole tree after the grace period [T-1 fix for AC-SCAF-5]

## e2e — Playwright (`@nomodesk/e2e`)
- `e2e/playwright.config.ts`, `global-setup.ts`, `fixtures/` — built standalone web server plus API on the test database, fixed clock, migrate and seed, `signInAs`, axe helper; projects `chromium` and `webkit-smoke` [T-4, T-10]
- `e2e/tests/` — tests-first journeys and `@a11y` checks with AC ids; test-engineer only
- `e2e/regression/` — visual baselines and golden responses, added after the user accepts the screens
- `e2e/lighthouse.mjs` — `runLighthouse`, used by the Lighthouse acceptance test and by the gate step, auditing `/signin` [T-11]

## Infrastructure (Forge scaffold, completed by T-29)
- `docker/` — Dockerfiles for api and web, Caddyfile, compose files for dev, test, prod and smoke, Garage config
- `deploy/` — deploy, backup, restore, restore drill, smoke, storage init, `.env.example` for the server
- `docs/` — deployment notes (same-site domains, storage profile, seed), pre-production checklist, DPA template, subprocessor list [T-29]

## Built in wave 1 (actual, 15 Dec 2026)
- `apps/api/src/modules/auth/` — routes (six allow-listed `/auth` paths), `better-auth.ts`, `session.ts` + `lifetime.ts` (7-day cap, `sessionGate`), `keyed-lock.ts` (sign-in attempts serialised per email+IP), `admin.ts` (`createAuthAdmin`), `tokens.ts`. `modules/mail/` mailer + `templates/el`. `src/cli/set-password.ts`.
- `apps/api/src/modules/audit/` — `recorder.ts` (PgAuditRecorder), `routes.ts` (GET /audit, admin), `service.ts` (`purgeAuditLog`, job `audit.retention`), `meta.ts` (allow-list), `cursor.ts`.
- `apps/api/src/modules/{clients,matters,people,taxonomy,practice}/` — read API (register, client card, matter page, lists, practice summary); `practice/auth.ts` `requireAuth`; `mattersRepo.assertActive` is the write guard.
- `apps/api/src/modules/{actions,events,today}/` — complete/reopen, quick time (one upsert on the partial quick index), timeline (`events/cursor.ts`), GET /today.
- `apps/api/src/seed/` — `index.ts` `runSeed`, `guard.ts` `assertDemoData` (reset refuses non-demo data), `reset.ts`, `data/*`, `steps/01..06`; CLI `src/seed.ts` (`pnpm --filter @nomodesk/api db:seed [-- --reset]`).
- `packages/shared/src/domain/text.ts` — `excerpt()`.
- `apps/web/src/app/(public)/{signin,forgot-password,reset-password}`, `(app)/{ready,account,today,register,clients/[clientId],matters/[matterId]}`.
- `apps/web/src/features/auth/` (`redirect.ts` `safeNext`), `account/`, `today/` (`StepRow`, `mutations.ts`, `failures.ts` kept quick-time failures, `due.ts`), `register/` (`useBusinessDate`, `BusinessDateNotice`), `client/`, `matter/` (header, sidebar, timeline, steps, `useStepCompletion`). People list cache key `["people","list"]` is defined in both `client/queries.ts` and `matter/queries.ts` (harden: one module).
- `apps/web/src/components/shell/` — `AccountMenu`, `MobileMenu`, `DemoNotice`, `HeaderEnd`, `ShellNotices`; `nav.ts` enables `today`, `register`.
- `e2e/lighthouse.mjs` (`runLighthouse`), `e2e/global-setup.ts` (seeds only a `_test` database).
