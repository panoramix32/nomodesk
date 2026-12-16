# REPO MAP — Nomodesk (planned structure, G3)
> One line per directory. Orient here instead of reading the tree; update when the structure changes.
> Product truth: `.forge/spec/SPEC.md`, `ACCEPTANCE.md`, `TASKS.md`, `cards.json`. Card ids in brackets show who creates the directory.

## Root
- `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`, `eslint.config.mjs`, `.env.example`, `README.md` — workspace, scripts (`dev`, `build`, `lint`, `typecheck`, `test:unit`, `test:integration`, `db:migrate`, `db:seed`), all environment variables, quickstart [T-1]
- `forge.gate.json`, `scripts/` — gate runner, AC trace, no-skip check (Forge scaffold; do not edit in cards)
- `.forge/` — brief, research, design, spec, state, gate logs (not shipped)
- `.github/workflows/` — CI, release, deploy, visual baselines (Forge scaffold; CI mode is off)

## apps/api — Fastify API (`@nomodesk/api`)
- `apps/api/drizzle/` — SQL migrations and drizzle journal; one initial migration for the whole v1 schema [T-2]; `0001` in wave 3: link order column, chain and matter integrity, the only follow-up migration of v1 [T-34]
- `apps/api/src/app.ts`, `server.ts` — `buildApp()` factory and the listening entrypoint [T-5]
- `apps/api/src/config/` — zod environment schema, production refusals [T-5]
- `apps/api/src/plugins/` — helmet, CORS, Origin check, body limit, rate limit, error handler, default-deny auth hook, swagger, jobs (pg-boss), health registry [T-5]; `logging.ts` passes every logged error through `lib/safe-error.ts` [wave 2 fix]
- `apps/api/src/lib/` — clock, problem and AppError, `defineRoute`, audit recorder interface, pagination helpers [T-5]; `safe-error.ts`, the only shape in which an error reaches a log line [wave 2 fix]
- `apps/api/src/db/` — `client.ts` (pool, `withTransaction`) [T-5]; `schema/` Drizzle tables including `calendar_feeds`, `migrate.ts` [T-2]
- `apps/api/src/migrate.ts`, `seed.ts` — CLI entrypoints built to `dist/migrate.js`, `dist/seed.js` [T-2, T-10]
- `apps/api/src/cli/` — operator commands (`set-password`) [T-6]; `storage-check`, the object-store round trip of the production smoke run [T-29]
- `apps/api/src/modules/system/` — `/health`, `/config` [T-5]; `/business-date`, not recorded in the audit log [T-35]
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
- `apps/api/src/seed/` — seed runner; `data/` prototype data as typed constants; `steps/` seed steps run in name order (`01` to `06`, `60-attachments`); `fixtures/placeholder-files.ts` builds the placeholder PDF and DOCX in code [T-10, T-16]
- `apps/api/test/setup/`, `test/helpers/` — per-worker schema setup, `createTestApp`, fake session and audit helpers [T-5]; `test/helpers/ac/` is the plumbing of the acceptance tests and belongs to the tests-first set
- `apps/api/test/ac/` — tests-first files with AC ids (`*.test.ts` unit, `*.int.test.ts` integration); test-engineer only

## apps/web — Next.js standalone (`@nomodesk/web`)
- `apps/web/messages/el/` — one JSON file per namespace: common, errors, auth, account, today, register, client, matter, timeline, steps, composer, lookup, newClient, newMatter, calendar, finance, settings, privacy, legal [T-4 creates all; feature cards fill their own]; wave 3 adds ical, settingsTemplates and settingsUsers, created empty and registered in `src/i18n/messages.ts` by the orchestrator before the wave [filled by T-37, T-39, T-38]
- `apps/web/src/app/` — root layout, `not-found.tsx`, `error.tsx`, `global-error.tsx`, `healthz/route.ts` (web liveness, 200 without a session) [T-4]
- `apps/web/src/app/(public)/` — `signin`, `forgot-password`, `reset-password` [T-11]; `legal/terms`, `legal/privacy`, `legal/cookies` and the footer links in `layout.tsx` [T-40]
- `apps/web/src/app/(app)/` — signed-in layout with `AuthGate` and `AppShell` [T-4]
- `apps/web/src/app/(app)/ready/`, `account/` — first-login screen, account page [T-11]
- `apps/web/src/app/(app)/today/` — Σήμερα [T-12; composer mounting T-19]
- `apps/web/src/app/(app)/register/` — Φάκελοι [T-13]
- `apps/web/src/app/(app)/clients/` — `[clientId]` client card [T-13]; `new` [T-20]
- `apps/web/src/app/(app)/matters/` — `[matterId]` matter page [T-14]; `new` [T-21]
- `apps/web/src/app/(app)/calendar/`, `finance/` — wave 3 screens [T-25, T-26]
- `apps/web/src/app/(app)/settings/` — Ευρετήριο as four routes under one layout: `layout.tsx` with the sub-navigation, `page.tsx` (redirect) and `categories/` [T-27]; `templates/` [T-39]; `users/` and `audit/` [T-38]
- `apps/web/src/components/ui/` — primitives from the tokens: Button, Field, inputs, ToggleGroup, SectionHead, Ledger, Notice, EmptyState, ErrorState, Skeleton, Dialog, Kbd, WhoBadge [T-4]
- `apps/web/src/components/shell/` — AppShell, header navigation, toast and live region [T-4]; account menu, mobile menu, demo notice [T-11]; practice name beside the mark in `AppShell` [T-32]; lookup trigger, "Νέα εγγραφή" link in `HeaderEnd` and `entry/` [T-20]
- `apps/web/src/features/auth/`, `account/` — sign-in, recovery, change password [T-11]; my-data download [T-28]
- `apps/web/src/features/today/` — sections, `StepRow`, quick-time and completion hooks, logged-today panel [T-12]
- `apps/web/src/features/register/`, `client/` — register index and lines, client card [T-13]; buttons, empty state, edit [T-20]; data controls [T-28]
- `apps/web/src/features/matter/` — `header/`, `sidebar/`, `timeline/`, `steps/`, one public component each [T-14]; timeline entry actions [T-19]; step editor, named dates, edit and archive [T-21]
- `apps/web/src/features/composer/` — `Composer`, `MatterPicker`, uploads with retry [T-19]
- `apps/web/src/features/lookup/`, `new-client/` — palette and shortcuts, new-client form [T-20]
- `apps/web/src/features/new-matter/` — category index, template choice, live preview [T-21]
- `apps/web/src/features/calendar/`, `finance/`, `privacy/` — wave 3 features [T-25, T-26, T-28]; `ical/` — the iCal subscription panel `IcalPanel`, mounted by the calendar page [T-37]; `legal/` [T-40]
- `apps/web/src/features/settings/` — `shell/` (`useIsAdmin`) and `categories/` [T-27]; `templates/` [T-39]; `users/` and `audit/` [T-38]
- `apps/web/src/lib/` — `api` client instance, `usePublicConfig` (demo and mail flags from `GET /config`), query client, keyboard helpers [T-4]; `people.ts`, the one module that owns the people list query [T-32]
- `apps/web/src/i18n/` — next-intl request config and the namespace index [T-4]
- `apps/web/src/proxy.ts` — nonce CSP (Next 16 renamed middleware.ts to proxy.ts); the policy itself is the pure function in `src/lib/csp.ts` [T-4]
- `apps/web/src/nav.ts` — navigation registry and enabled items (integration file: T-4, then T-11, then T-25)
- `apps/web/test/setup/` — jsdom, Testing Library and MSW setup [T-4]
- `apps/web/test/ac/`, `test/fixtures/` — tests-first component tests with AC ids and the mocked API, route renderer and DOM helpers they share; test-engineer only

## packages
- `packages/shared/src/` — zod schemas per domain (`common`, `auth`, `people`, `taxonomy`, `clients`, `matters`, `actions`, `events`, `attachments`, `search`, `calendar`, `finance`, `admin`, `audit`, `privacy`, `problem`), `routes.ts` route table, `index.ts` [T-3; contract owner per wave: T-8, T-31, T-33]
- `packages/shared/src/domain/` — pure rules: dates and working days, template instantiation, step moves, Greek normalisation, matter codes, money, formatters, links [T-3]
- `packages/shared/test/ac/` — tests-first unit tests; test-engineer only
- `packages/api-client/src/` — typed fetch client derived from the route table, `ApiError`, auth wrappers, upload and download helpers [T-3]
- `packages/ui-tokens/` — `tokens.json` (copy of the design tokens of record), build script, generated CSS variables and Tailwind theme, light only [T-4]
- `packages/repo-checks/` — repository-level static tests: README scripts, Greek literals outside the catalogue, compose environment coverage, one people-list query in the web app [T-1; tests by the test-engineer in `test/`]
- `packages/repo-checks/src/dev.mjs` — launcher behind the root `pnpm dev` script: runs `turbo run dev`, forwards stop signals as SIGTERM, force-kills the whole tree after the grace period [T-1 fix for AC-SCAF-5]

## e2e — Playwright (`@nomodesk/e2e`)
- `e2e/playwright.config.ts`, `global-setup.ts`, `fixtures/` — built standalone web server plus API on the test database, fixed clock, migrate and seed, `signInAs`, axe helper; projects `chromium` and `webkit-smoke` [T-4, T-10]
- `e2e/tests/` — tests-first journeys and `@a11y` checks with AC ids; test-engineer only
- `e2e/regression/` — visual baselines and golden responses, added after the user accepts the screens
- `e2e/lighthouse.mjs` — `runLighthouse`, used by the Lighthouse acceptance test and by the gate step, auditing `/signin` [T-11]

## Infrastructure (Forge scaffold, completed by T-29; documents by T-42)
- `docker/` — Dockerfiles for api and web, Caddyfile, compose files for dev, test, prod and smoke, Garage config
- `deploy/` — deploy, backup, restore, restore drill, smoke, storage init, `.env.example` for the server
- `docs/` — deployment notes (same-site domains, storage profile, seed), pre-production checklist, DPA template, subprocessor list [T-42]
- `.nvmrc` — Node 24, with `engines` `>=24` in the root `package.json` [T-29; merged only once the build machine runs Node 24]

## Built in wave 1 (actual, 15 Dec 2026)
- `apps/api/src/modules/auth/` — routes (six allow-listed `/auth` paths), `better-auth.ts`, `session.ts` + `lifetime.ts` (7-day cap, `sessionGate`), `keyed-lock.ts` (sign-in attempts serialised per email+IP), `admin.ts` (`createAuthAdmin`), `tokens.ts`. `modules/mail/` mailer + `templates/el`. `src/cli/set-password.ts`.
- `apps/api/src/modules/audit/` — `recorder.ts` (PgAuditRecorder), `routes.ts` (GET /audit, admin), `service.ts` (`purgeAuditLog`, job `audit.retention`), `meta.ts` (allow-list), `cursor.ts`.
- `apps/api/src/modules/{clients,matters,people,taxonomy,practice}/` — read API (register, client card, matter page, lists, practice summary); `practice/auth.ts` `requireAuth`; `mattersRepo.assertActive` is the write guard.
- `apps/api/src/modules/{actions,events,today}/` — complete/reopen, quick time (one upsert on the partial quick index), timeline (`events/cursor.ts`), GET /today.
- `apps/api/src/seed/` — `index.ts` `runSeed`, `guard.ts` `assertDemoData` (reset refuses non-demo data), `reset.ts`, `data/*`, `steps/01..06`; CLI `src/seed.ts` (`pnpm --filter @nomodesk/api db:seed [-- --reset]`).
- `packages/shared/src/domain/text.ts` — `excerpt()`.
- `apps/web/src/app/(public)/{signin,forgot-password,reset-password}`, `(app)/{ready,account,today,register,clients/[clientId],matters/[matterId]}`.
- `apps/web/src/features/auth/` (`redirect.ts` `safeNext`), `account/`, `today/` (`StepRow`, `mutations.ts`, `failures.ts` kept quick-time failures, `due.ts`), `register/`, `client/`, `matter/` (header, sidebar, timeline, steps, `useStepCompletion`, `useBusinessDate` in `matter/queries.ts`). Changed in wave 2: `register/BusinessDateNotice.tsx` and the register's own `useBusinessDate` are gone (Φάκελοι and the client card read `businessDate` from their own answer); the people list key lives only in `lib/people.ts`.
- `apps/web/src/components/shell/` — `AccountMenu`, `MobileMenu`, `DemoNotice`, `HeaderEnd`, `ShellNotices`; `nav.ts` enables `today`, `register`.
- `e2e/lighthouse.mjs` (`runLighthouse`), `e2e/global-setup.ts` (seeds only a `_test` database).

## Built in wave 2 (actual, 15 Dec 2026)
> Cards T-31, T-32, T-15 to T-21 and the log-privacy integration fix (merge c574f78), all on `main`. One fix is still on a branch: the new-client problem classification (`features/new-client/problem.ts`, `useProblemText.ts`), the palette's busy list and the stale-template error of `NewMatterScreen`. Read those spots after it merges; they are not described here.

### apps/api
- `modules/events/writes.ts` — `eventsService.createEvent | updateEvent | deleteEvent(tx, auth, …)`, framework-free, inside the caller's transaction; the route (`POST /matters/:matterId/events`, `PATCH` and `DELETE /events/:eventId`) records the audit rows in the same transaction. Create share-locks the matter row; edit and delete lock the entry row first.
- `modules/events/rules.ts` — `canModifyEvent` (author or admin), `mergeTimes`, `minutesOf`, `toNewLinks`, `buildPatch`, `invalidField`, `EVENT_PROBLEMS` (`event.step-other-matter` and `event.quick-conflict` are module-local codes).
- `modules/events/repo.ts` — `resolveRateCents(tx, matterId, authorPersonId, practiceId?)`: the rate snapshot taken once at creation (matter rate, else the author's default, 0 for an external; a missing matter or author is 404, never 0). An edit never re-prices. Also `eventsRepo.lockMatterShared`, `lockForWrite`.
- `modules/events/hooks.ts` — `app.eventDeleteHooks` (`add`, `run`, `size`); `EventDeleteHook = (tx, eventId) => Promise<void | AfterCommit>`; `runAfterCommit(callbacks, onError)`. A hook touches only rows inside the transaction and returns a callback for anything outside the database; the route runs callbacks after COMMIT. Register in `onReady`, never in a plugin body: modules load in name order and `attachments` loads before `events`.
- `modules/attachments/routes.ts` — `POST /events/:eventId/attachments` (multipart `file`), `GET /attachments/:attachmentId/download`, `DELETE /attachments/:attachmentId`; decorates `app.storage` and `app.uploadGate`, adds the `storage` health check and the event-delete hook. Multipart is registered in an encapsulated child only.
- `modules/attachments/service.ts` — `storeUpload(deps, auth, eventId, file)`: pre-check without locks, then `store.put` **with no transaction open**, then one short transaction that re-checks the count and the quota under locks, inserts the row and the audit row. A refused transaction removes the object; a failed COMMIT keeps it and reports a possible orphan by id. Deletes (`deleteAttachment`, `deleteForEvent`, `deleteForClient`) remove rows in the transaction and objects after it.
- `modules/attachments/upload-gate.ts` — `UPLOAD_LIMITS` (per practice: 4 active, 16 waiting, queue wait 30 s, body idle 20 s, body total 300 s, lease 420 s, `Retry-After` 5 s; code constants, not environment variables), `UploadGate.acquire`, `UploadInterrupted`. `receive.ts` — `receiveUploadGuarded(request, maxBytes, { signal, idleMs, totalMs })`, a body read that always settles.
- `modules/attachments/storage/` — `ObjectStore { put, get, delete, status }`, `createObjectStore(env, injected?)`, drivers `S3ObjectStore`, `FsObjectStore`, `OffObjectStore`; `attachmentKey` and `KEY_PATTERN` (`p/<practice>/c/<client>/m/<matter>/<attachment>`); `StorageError` carries a fixed word and a `causeCode`, never a key or a file name. `rules.ts` — `detectType` (sniffed from bytes), `safeFileName`, `contentDisposition`, `sha256Hex`.
- `modules/clients-write/` — `POST /clients`, `PATCH /clients/:clientId`, `GET /clients/duplicates` (one `view` audit row per call); `service.ts`: `buildNewClient`, `buildPatch`, `buildDuplicates`, `EDITABLE_FIELDS`, `tidyName`.
- `modules/search/` — `GET /lookup`, one `view` audit row per call (meta: query length and counts, never the text). `repo.ts`: `MAX_CLIENTS` 5, `MAX_MATTERS` 6, `MAX_RECENT_CLIENTS` 4, `MAX_RECENT_MATTERS` 4, every statement with its own LIMIT. `text.ts`: `assertSingleLineText(fields)` (400 before any database call for control characters and lone surrogates; also used by `clients-write`), `searchQuery`, `containsPattern` / `prefixPattern` (escape `!`), `normalizedSql` (a `translate` table, not `lower()`: the test database runs under ctype `C`).
- `modules/matters-write/` — `GET /matters/next-code`, `POST /matters`, `PATCH /matters/:matterId`, `POST …/archive`, `POST …/reopen`, `PUT …/anchor-dates`; `writes.ts`: `openMatter`, `updateMatter`, `archiveMatter`, `reopenMatter`, `setAnchorDates`, `nextCode`, `toMatter`. Matter code counter: `mattersWriteRepo.allocateSeq` is one upsert on `matter_counters` whose row stays locked to the end of the transaction (a rolled-back open returns its number); `peekSeq` reserves nothing.
- **Lock order for every write on a matter: matter row → chain row → step rows, never the reverse.** Content writes take the matter `for share` (`eventsRepo.lockMatterShared`, `actions/writes.ts` `activeMatterShared`); edit, archive, reopen and named dates take it `for update` (`mattersWriteRepo.lockForUpdate`).
- `modules/actions/writes.ts` — `createStep`, `updateStep`, `deleteStep`, `replaceChainSteps` (`PUT /matters/:matterId/chains/:chainId/steps`, 409 `chain.stale` when the version differs), `activePerson`. `service.ts`: `planChainReplace`, `buildStepPatch`, `STEP_PROBLEMS`. `repo.ts`: `setStatus` is the one path for complete, reopen and the composer's "mark done"; it locks the chain before the step and raises the chain version only when the step really changed. `chainsRepo.lockById | lockForMatter | lockForWrite | bumpVersion`.
- Read models (T-31): `matters/repo.ts` `chainLengthSql`; register order, `dueCounts` and `businessDate` in `matters/service.ts` (also home of `ClientMatterRow`); client card order and `leadName` in `clients/service.ts`; ready-screen names in `practice/`.
- `lib/safe-error.ts` — `safeError(value)`, `safeErrorWithWithheld`, `isSafeError`. **What may reach a log line:** the error class, a stable code (SQLSTATE, Node or problem code), pg object names (constraint, table, column), strict V8 stack frames, zod issue paths and codes, and the message only of our own classes (`AppError`, `AuditEntryError`, `ConfigError`, `SeedRefusedError`). Never SQL, bound parameters, pg `detail`, a library's message, a file name or a storage key.
- `plugins/logging.ts` — a pino `logMethod` hook rewrites every error handed to any log call (`sanitiseLogArgs`), serialisers and `REDACT_PATHS` are the second net; `fatalRecord` and `installProcessHandlers` cover startup, unhandled rejections and `db/migrate.ts`. `plugins/log-calls.test.ts` scans `apps/api/src` and fails on `err.message`, `${err}` or `String(err)` in a log call.
- `seed/steps/60-attachments.ts` — the 10 prototype files, stored through the configured driver (`fixtures/placeholder-files.ts`, `data/uploads.ts`); stores nothing with `STORAGE_DRIVER=off`; removes what it wrote if a later put or insert fails.

### packages/shared (contract owner T-31)
- Added fields: `StepSummary.chainPosition` and `chainLength`; `TodayAction.chainLength`; `RegisterResponse.businessDate` and `dueCounts`; `RegisterLine.lastEventKind`, `lastEventAuthorName`, `lastEventAuthorInitials`; `ClientCardResponse.businessDate`; `ClientMatterSummary.leadName`; `LookupResponse.businessDate`; `PracticeSummaryResponse.counts.activeMatters` and `archivedMatters`, `categoryNames`, `templateNames`; `PROBLEM_CODES.actionDone` and `timeDayLimit`. `OpenMatterRequest` accepts and ignores `steps` (the one exception to its strict schema).
- `domain/text.ts` — the Greek-first name order: `compareNamesGreekFirst`, `nameSortKey`, `compareNameKeys`, `sortByNameGreekFirst(items)` (Greek, then Latin, then the rest; ties by id), `compareCodePoints`. Independent of database collation; the SQL twin is `search/text.ts` `scriptRankSql`.

### apps/web
- Routes added under `app/(app)`: `clients/new` (`?name=`), `matters/new` (`?clientId=`); `today` now reads `?log=1` (opens the matter picker). No new entry in `nav.ts`.
- `lib/people.ts` — `usePeopleList({ enabled, staleTime, select })` and `PEOPLE_LIST_KEY`; the only reader of `GET /people`, caches the raw answer (`packages/repo-checks/test/people-query.test.ts` enforces it).
- `features/composer/` — `Composer`, `MatterPicker` (active matters of `GET /register`, filtered in the browser), `EntryFields`, `EntryUploads`; `form.ts` (`checkEntry`, `buildCreateRequest`, `buildUpdateRequest`, `refuseFile`, `FILE_ACCEPT`), `mutations.ts` (`useCreateEvent`, `useUpdateEvent`, `useDeleteEvent`), `invalidate.ts` `invalidateAfterEventWrite(queryClient, matterId)`.
- `features/composer/drafts.ts` + `owner.ts` — in-memory drafts (`matterDraftKey`, `todayDraftKey`, `editDraftKey`) bound to the signed-in person: `watchPerson` and `OwnerWatch` empty the stores when the person in the `["me"]` cache changes or disappears. Nothing goes to localStorage or sessionStorage (notes can be privileged).
- `features/composer/outcome.ts` — the unknown-outcome flow: a save with no answer or a 5xx (`isUnknownOutcome`) is never resent blindly; `findSavedCopy` matches by entry ids read before the save. `unloadGuard.ts` `holdUnloadGuard(holder, hold)` is the one `beforeunload` listener. `uploads.ts` `UploadStore`: one request per file after the entry exists, failed files stay with a retry, items belong to the person who chose them.
- `features/matter/timeline/` — `ComposerBar`, `EntryEditForm` (PATCH in place), `DeleteEntryDialog`, entry actions in `TimelineEntry`.
- `features/today/log/` — `useTodayLogState`, `TodayLogProvider`, `LogBar`, `PenButton`; the state lives in `TodayScreen`, which keeps the last answer on screen when a refetch fails, so an open composer is not torn down.
- `features/new-matter/` — `NewMatterScreen`, `Preview` (shared `instantiateTemplate` on the API's business date), `model.ts`, `queries.ts` (`useCategories`, `useTemplates`, `useClientList`, `useNextCode`).
- `features/matter/steps/` — `StepEditor`, `AddStepForm`, `StepDateField`, `useUnsavedGuard`; `draft.ts` (`draftFromChain`, `requestOf`, `isDraftDirty`); `stale.ts` (`diffStale`, `rebaseOnLive`, `withoutVanishedSteps`) merges the user's own edits onto the live chain after a 409, and `StalePanel` names every removal and overwrite before saving the list as it is. `mutations.ts`: `useReplaceChain`, `useAddStandaloneStep`, `refreshEverything`, `storeMatterPage`.
- `features/matter/header/` (`EditMatterDialog`, `ArchiveDialog`, mutations) and `sidebar/` (`NamedDates`, `useSetAnchorDates`, `changedStepDates`): every answer is the whole matter page.
- `features/lookup/` — `LookupPalette`, `items.ts`, `useLookupShortcuts` (`/`, Ctrl+K, Cmd+K), `queries.ts` (`fetchLookup(q, signal)`, `LOOKUP_DEBOUNCE_MS` 250). **Request discipline: every lookup is an audit row.** No request while closed, "recent" once on opening, one request per distinct string, unwanted requests aborted. It calls `fetch` itself because the api-client has no abort option.
- `features/new-client/` — `NewClientScreen`, `ClientFields`, `DuplicateHint`, `form.ts`, `useDuplicates` (300 ms, from 4 normalised characters, once per name: the route is audited), `mutations.ts` (`useCreateClient`, `useUpdateClient`, `refreshAfterClientWrite`). A create is never repeated automatically.
- `features/client/edit/EditClientDialog.tsx` — sends only changed fields, `null` clears an optional one.
- `components/shell/entry/` — `LookupHost` (owns the one palette, `useLookupControl`), `HeaderEntries` (`LookupButton`, `NewEntryLink`, `NEW_ENTRY_HREF = "/today?log=1"`).

### Tests
- `apps/api/test/ac/` (wave 2): `events-write`, `attachments`, `actions-write`, `matters-write`, `lookup-clients`, `register-order`, `audit-writes`, `logs-privacy`, `seed-attachments` (all `.int.test.ts`). Helpers in `test/helpers/ac/`: `wave2.ts` (`seededWorld`, `officeWorld`, `call`, `postMultipart`, `problemOf`, SQL fixtures), `files.ts` (real bytes per file type, `multipartUpload`), `store.ts` (`MemoryStore`, passed as `createTestApp({ storage })`).
- `apps/web/test/ac/` (wave 2): `composer`, `lookup`, `new-client`, `new-matter`, `step-editing`, `amendment`. Fixtures: `demo-api-w2.ts` (`installDemoApiW2`, `watchRequests`), `route-w2.tsx` (`renderRouteW2`, optional shared QueryClient), `w2-dom.ts` (`usePinnedBrowserClock`, pinned to 2031 so nothing may read the browser clock).
- `packages/shared/test/ac/wave2-contract.test.ts`; `e2e/tests/wave2-screens.spec.ts` (long practice name, 390 px, axe, the three seconds of the lookup; read-only on the seed).

### Traps for wave 3
- React Query: one key, one cached shape; cache the raw answer and pick with `select`. Keys: `PEOPLE_LIST_KEY` `["people","list"]` (only from `lib/people.ts`), `["clients","list"]`, `["clients","duplicates", name]`, `["client", id]`, `["matter", id]`, `["timeline", id]`, `["register", groupBy, categoryId]`, `["today", scope]`, `["lookup", q]`, `["categories","list"]`, `["templates","list"]`, `["matters","next-code"]`, `["me"]`. A second shape under an existing key crashed the matter page in wave 1.
- No Greek letter in any `.tsx` under `apps/web/src`, comments included; text lives in `apps/web/messages/el`. New problem codes need a text in `errors.json`.
- Chain version: any change to a chain step raises it (chain replace, a single-step edit, complete, reopen, named dates that move a step), so a draft made before answers 409 `chain.stale`. New writes on chain steps must lock the chain and call `chainsRepo.bumpVersion`.
- Audited reads (`/lookup`, `/clients/duplicates`, `/today`, detail pages) cost an audit row per request: debounce, cache per key, abort. The matter page and `NewMatterScreen` still take the business date from `GET /today` (`useBusinessDate`); that move to `GET /business-date` is deferred (approval of the AC-UX-5 test edit pending, ruling 15 Dec); the route itself is built in wave 3 (T-35 route, T-41 hook), and the frozen AC-UX-5 test then needs an approved edit.
- Never call storage inside a database transaction; never log an error by its message (`request.log.error({ err })` only).
- Module-local problem codes (`EVENT_PROBLEMS`, `STEP_PROBLEMS`, `MATTER_PROBLEMS`, `UPLOAD_CONFLICT`) are not in `PROBLEM_CODES` yet: T-33 adds the 12 codes, T-34 and T-35 delete the module constants.
- Wave 3 ownership: `packages/shared` and `packages/api-client` belong to T-33 only; `apps/api/drizzle` and `db/schema` to T-34; `modules/attachments`, `matters`, `matters-write`, `search`, `clients-write`, `system` to T-35; `modules/events`, `actions` and `seed` to T-34; `apps/api/src/config` to T-29. A card that needs a change there reports it.
- Worktrees: check `git log -1` first. At the time of writing `origin/main` stops at the tests-first commit d4442ae, 57 commits behind local `main`; a worktree cut from it has no wave 2 code.
- Red proof: automatic targeting only sees files changed since `wave start`. A tests-first set committed before that needs `--red-proof --all` or `--files`.

## Built in wave 3 (actual, 16 Dec 2026)
> All wave 3 cards and the integration fixes W3-INT-1 to W3-INT-7, on `main`. The module-local problem constants named under "Traps for wave 3" are gone: every code is in `PROBLEM_CODES`.

### apps/api
- `drizzle/0001_links_order_chain_matter.sql` (+ `meta/0001_snapshot.json`) — `event_links.position`, `chains` unique `(id, matter_id)`, `actions (chain_id, matter_id)` foreign key; pre-check stops on a step in another matter's chain; constraints `NOT VALID` then `VALIDATE`. Test: `src/db/schema/migrate-0001.int.test.ts`.
- `src/plugins/json-body.ts` — app-wide JSON parser, registered first in `app.ts`: an empty body with `Content-Type: application/json` is no body; anything else goes to Fastify's parser.
- `src/modules/ical/framework-errors.ts` — `handleFrameworkError`, `MAX_PARAM_LENGTH` (wired in `app.ts` as `frameworkErrors` and `routerOptions.maxParamLength`): a badly encoded or over-long URL is routed again, so a bad feed token answers like an unknown one. Never logs the URL.
- `src/modules/ical/` — `routes.ts` (`GET | POST | DELETE /me/calendar-feed`, public `GET /ical/:token/nomodesk.ics`), `token.ts` (`newFeedToken`, `hashFeedToken`, `feedUrl`), `ics.ts` (`buildIcs`, folding, escaping), `service.ts` (`FEED_WINDOW` 30 days back, 365 ahead; `FEED_LIMITS` 60 per token and 30 unknown per IP an hour; `revokeForPerson`), `repo.ts`.
- `src/modules/calendar/` — `GET /calendar`; `service.ts` `buildCalendar`, `daysOf`, `calendarCounts`; `repo.ts`.
- `src/modules/finance/` — `GET /finance/statement`, `GET | POST /invoices`, `DELETE /invoices/:invoiceId`, `POST /invoices/:invoiceId/payments`, `DELETE /payments/:paymentId`; `reads.ts` (`inReadSnapshot`, `readStatementInputs`), `writes.ts` (`financeWrites`), `service.ts` (`buildStatement`, `buildNewInvoice`, `assertPaymentFits`, `LEDGER_MONTHS` 3, `RECEIPT_MONTHS` 6), `repo.ts`.
- `src/modules/people/` — `GET /people`, admin `GET | POST /users`, `PATCH /users/:personId`, resend invite, external create and update; `guard.ts` (`requireAdmin`, `fieldError`, `fieldConflict`, `isUniqueViolation`), `order.ts` (`sortPeople`: users before externals, by name), `service.ts` (`peopleService`, `buildUserPatch`, `leavesAnAdmin`).
- `src/modules/taxonomy/` — category and template lists; admin category create and update, template create, save, review, archive; `service.ts` (`assembleTemplates`, `buildCategoryPatch`, `contentChanged`, `nameTaken`).
- `src/modules/privacy/` — `GET /clients/:clientId/export` (ZIP), `DELETE /clients/:clientId`, `GET /me/export`, `DELETE /users/:personId`; `service.ts` (`collectClientExport`, `planClientArchive`, `deleteClientRows`, `removeUserRows`, `buildMyDataExport`, `withConflictRetry`, `CLIENT_EXPORT_LIMIT` 5 an hour), `archive.ts` (`writeClientArchive`, `appendEntry`), `names.ts` (`safeSegment`, `UniqueNames`, `matterFolders`, `filePaths`), `repo.ts`.
- `src/modules/system/` — `GET /business-date` (`service.ts` `businessDateAnswer`), not audited.
- `src/cli/storage-check.ts` — `node dist/cli/storage-check.js`: writes, reads back, compares and deletes a 1 MiB object through the configured driver; exit 0 or 1.

### packages/shared (contract owner T-33)
- `problem.ts` — the 12 former module-local codes plus `personDuplicateEmail` and `templateDuplicateName`; one source for API and web.
- `common.ts` — text rules `freeText`, `requiredText(max)`, `optionalText(max)`; `storedCents`, `StoredCents`, `MAX_STORED_CENTS`; `BusinessDateResponse`.
- `domain/text.ts` — `textFault`, `freeTextCheck` (control characters, broken encoding). `domain/templates.ts` — `dueFromAnchor(step, base)`.
- `routes.ts` — `businessDate` added; every other wave 3 route was already in the table.

### apps/web
- `features/calendar/` — `CalendarScreen`, `MonthGrid`, `WeekList`, `Agenda`, `model.ts` (civil-date arithmetic, `MAX_RANGE_DAYS` 62), `queries.ts`. Page `app/(app)/calendar/` also mounts `IcalPanel`.
- `features/ical/` — `IcalPanel`, `state.ts` (the feed URL lives only in the panel's state), `owner.ts` (dropped when the signed-in person changes), `queries.ts`.
- `features/finance/` — `FinanceScreen`, `Statement`, `BillableLedger`, `InvoicesLedger`, `ReceiptsTable`, `RecordInvoiceForm`, `PaymentDialog`, `DeleteInvoiceDialog`; `useGuardedWrite.ts` (one request per press, an unanswered write is never resent), `problems.ts`, `money.ts`, `months.ts`, `queries.ts` (`useBusinessDate`, key `["finance","business-date"]`).
- `features/settings/shell/` — `SettingsFrame`, `SettingsNav`, `sections.ts` (four routes), `useIsAdmin`. `categories/` — `CategoriesScreen`, add, rename, archive dialogs, `groups.ts`, `mutations.ts`. `templates/` — `TemplatesScreen`, `TemplateEditor`, `TemplateCard`, `StepFields`, `draft.ts`. `users/` — `UsersScreen`, `InviteDialog`, `EditUserDialog`, `ExternalDialog`, `ResendInvite`, `useGuardedCreate.ts`, `rate.ts`. `audit/` — `AuditScreen`, `rows.ts`.
- `features/privacy/` — `ClientDataControls` (mounted by `features/client/ClientDangerZone.tsx`), `DeleteClientDialog`, `DownloadStatus`, `purge.ts` (drops the query cache after a deletion), `download.ts` + `useFileDownload.ts` (fetch first, then hand to the browser), `outcome.ts`, `names.ts` (typed confirmation, NFC).
- `features/account/MyDataPanel.tsx` — own-data download, mounted by `AccountScreen`.
- `features/legal/` — `LegalPage`, `LegalVersion`, `PublicFooter`, `content.ts`; pages `app/(public)/legal/{terms,privacy,cookies}`; `app/(public)/layout.tsx` renders the footer.
- `features/matter/timeline/` — `EntryLinksEditor`, `EntryFilesEditor` inside `EntryEditForm`.
- `components/ui/Dialog.tsx` — children in `.dialog-body`, `footer` in `.dialog-foot` (`styles/components.css`). `components/ui/Ledger.tsx` — `explicitRoles` writes the table roles out, for tables restyled as stacked blocks at 390 px (`InvoicesLedger`, `UsersScreen`).
- `nav.ts` — all five destinations enabled.

### Infrastructure and documents
- `docker/Caddyfile` — one log filter, kept identical on the default logger and each site's access log: `/ical/<token>` and every query string become `REDACTED`, `Referer`, cookies and authorisation headers deleted.
- `docker/compose.prod.yml` — fixed network (`COMPOSE_SUBNET`, `ip_range` `COMPOSE_IP_RANGE`), Caddy on `CADDY_IP`, the api's `TRUST_PROXY` set to that one address; the api service receives every variable of its environment schema except `DATABASE_URL`, `STORAGE_FS_DIR` and `FIXED_NOW`.
- `deploy/smoke-local.sh` — production stack with Garage and seed, then `storage-check`, `deploy/smoke-upload.mjs` (sign in, upload, download byte-identical, delete, through Caddy) and the probe-token check of Caddy's output. `deploy/smoke.sh` — `SMOKE_EXPECT_STORAGE=ok` also requires `storage` in `/health`.
- `docs/deploy.md`, `docs/pre-production-checklist.md`, `docs/dpa-template.md`, `docs/subprocessors.md`.

### Tests
- `apps/api/test/ac/` (wave 3): `admin`, `business-date`, `calendar`, `finance`, `gdpr`, `ical`, `limits-w3`, `links-w3`, `lookup-w3`, `migration-0001`, `perm-audit-w3` (`.int.test.ts`), `production-wiring.test.ts`. Helpers: `test/helpers/ac/wave3-office.ts`, `wave3-data.ts`.
- `apps/web/test/ac/` (wave 3): `calendar`, `finance`, `ical`, `settings`, `client-data`, `legal`, `entry-links`, `lookup-w3`, `nav-w3`. Fixtures: `demo-api-w3-office.ts`, `demo-api-w3-admin.ts`, `route-w3-office.tsx`, `route-w3-admin.tsx`.
- `packages/shared/test/ac/wave3-contract.test.ts`; `packages/repo-checks/test/wave3-wiring.test.ts` (problem codes, production wiring, Node 24, documents); `e2e/tests/wave3-screens.spec.ts`.
