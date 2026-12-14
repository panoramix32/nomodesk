# SPEC — Nomodesk v1.0.0  ·  Gate G3

> Sources: `.forge/brief/DEFINE.md` (G1), `.forge/design/DECISION.md` (G2), `.forge/design/web/selected/` (README, SCREENS, tokens, prototype), `.forge/DECISIONS.md`, the fixed decisions in the G3 brief. Where this spec and the prototype disagree, this spec wins and the difference is listed in §13 or §14.

## 1. Summary for sign-off
- **What exists after v1:** a Greek, responsive web application for one small law office. Sign-in, Σήμερα (every step due across all matters, one-click time), Φάκελοι (register by client or legal category), the client card (all matters, last event, next step), the matter page (timeline, steps, people, time), a composer for timeline entries with time, links and uploaded files, new client, new matter opened from a procedure template, step editing, the lookup palette, Ημερολόγιο, Οικονομικά (billable time, recorded invoices, receipts) and Ευρετήριο (categories, templates, users, rates, externals, access log).
- **For whom:** one practice, 5 to 10 users on Mac browsers. One admin role. External associates are records without login.
- **Deliverable:** a working application with login and database, seeded with the prototype's fictional data (11 clients, 18 matters, 37 events, 33 steps), dates relative to the day of seeding. **Not cleared for real client data** (§11.4 lists what must happen first).
- **Out of v1:** mobile app, multi-tenancy, sign-up, billing, issuing invoices or myDATA, AI, recording, court diary, KYC, client portal, dark theme, Dropbox API sync, mailbox integration, iCal feed (first candidate for a change request), malware scanning of uploads, Greek public holidays in date proposals, English catalogue.
- **Security baseline even in the demo:** cookie sessions, Argon2id, rate-limited auth, default-deny API, audit log of reads and writes on client and matter data, per-client export and deletion, TLS at the edge, secrets only from environment variables, no third-party requests of any kind.
- **Build size:** 29 task cards in 4 waves (wave 0 scaffold: 5; wave 1: 9; wave 2: 7; wave 3: 8). Sizes: 8 L, 21 M, 0 S. 10 cards are high risk. Up to 3 builders in parallel.
- **Token budget:** 39.4 M effective tokens from `.forge/budget.json` card values (8 × 2.3 M + 21 × 1.0 M). The fallback build budget was 15 M: the selected design scored 2 of 5 on build cost and this is what it costs. §12.3 lists what can be deferred to bring it down.
- **Acceptance criteria:** 231 (230 v1, 1 later): 40 in wave 0, 72 in wave 1, 73 in wave 2, 45 in wave 3. 56 of them come from NFRs and limits (§12.3).
- **Top risks:** (1) template content is legal advice in product form and no lawyer has reviewed it; (2) the user has not seen the design, so the wave 1 direction check can cause UI rework; (3) the build is unpaid and larger than DEFINE assumed; (4) someone enters real client data into the demo.

## 2. Architecture

```mermaid
flowchart LR
  U[User browser<br/>Safari or Chrome on Mac, phone] -->|HTTPS| C[Caddy<br/>TLS, HSTS, body limit]
  C -->|WEB_DOMAIN| W[web<br/>Next.js standalone]
  C -->|API_DOMAIN| A[api<br/>Fastify]
  A --> D[(Postgres 17)]
  A --> S[(Garage S3<br/>attachments)]
  A -->|SMTP| M[Mail provider<br/>invite, password reset]
  U -.->|link out only| X[Dropbox, mail client]
```

### 2.1 Services
| Service | What it does | Notes |
|---|---|---|
| `web` (apps/web) | Next.js App Router, `output: "standalone"`. Serves the shell and static assets. All data screens are client components that call the API from the browser. | No server-side data fetching for authenticated pages (ADR-2). Nonce CSP from middleware. |
| `api` (apps/api) | Fastify with the zod type provider. Auth, business rules, audit, uploads, mail, jobs. | Modules under `src/modules/<domain>/{routes,service,repo}.ts`, registered with `@fastify/autoload`. Services are framework-free. |
| `db` | Postgres 17. One database, one schema. | Drizzle migrations in `apps/api/drizzle/`. pg-boss keeps its own `pgboss` schema. |
| `storage` | Garage (S3 API), compose profile `storage`. | Not exposed through Caddy. Files leave only through the API. |
| `caddy` | TLS, HSTS, security headers, request body limit. | Existing scaffold. |

### 2.2 Data flow and origins
- The browser loads the app from `https://WEB_DOMAIN` and calls `https://API_DOMAIN` with `credentials: "include"`. **Both hosts must share a registrable domain** (for example `app.example.gr` and `api.example.gr`) so the SameSite=Lax session cookie is sent. Local development uses `localhost:3000` and `localhost:8080`, which are same-site.
- CORS on the API allows only the origins in `CORS_ORIGINS`, with credentials.
- Route protection in the browser is a client-side gate (`AuthGate` calls `GET /me`); the API is the authority and denies by default.

### 2.3 Background jobs (pg-boss, no Redis)
| Job | Schedule | Effect |
|---|---|---|
| `audit.retention` | daily 03:10 Europe/Athens | deletes audit rows older than `AUDIT_RETENTION_MONTHS` (24) |
| `auth.cleanup` | daily 03:20 | deletes expired sessions and verification tokens |

Job handlers are plain functions tested directly; tests do not start pg-boss.

### 2.4 Observability, backup, rollback
- Logs: pino JSON to stdout. `redact` covers `req.headers.authorization`, `req.headers.cookie`, `res.headers["set-cookie"]`, `*.password`, `*.token`, `*.newPassword`, `*.currentPassword`, and query strings on `/auth/*`. Request logs carry method, route pattern, status, duration, request id and person id. They never carry request bodies, client names, matter titles, note text or search terms.
- No error tracker and no analytics (fixed decision 5). Errors are in the logs with a request id that the UI shows to the user.
- `GET /health` → `{"status":"ok","db":"ok","storage":"ok"|"off","version":"x.y.z"}`; 503 with `"status":"degraded"` when the database or a configured storage is unreachable.
- Backup, restore and rollback use the scaffold scripts (`deploy/backup.sh`, `restore.sh`, `restore-drill.sh`, `deploy.sh`). With profile `storage` on, the backup includes the Garage volumes.

### 2.5 Clock
All "today" logic uses one `Clock` (`apps/api/src/lib/clock.ts`). The civil date is taken in `Europe/Athens`. `FIXED_NOW` (ISO instant) pins the clock for tests and e2e; the API refuses to boot with `FIXED_NOW` set when `NODE_ENV=production`.

## 3. Data model
Postgres. Ids are `uuid` (`gen_random_uuid()`), except Better Auth tables (text ids). Instants are `timestamptz`; civil dates are `date`; money is integer cents; rates are cents per hour. **Every business table has `practice_id uuid not null references practices(id)`** and every repository query filters on it (fixed decision 2). Queries use the Drizzle SQL builder, not the relational query API. Sorting of Greek names uses the normalised `*_search` columns, so no ICU collation is required.

PII classes: **I** identity or contact data, **P** privileged matter content (may contain special-category data), **F** financial, **A** authentication, **none**.

| Table | Key columns | Keys and indexes | PII |
|---|---|---|---|
| `practices` | `id`, `name`, `timezone` (default `Europe/Athens`), `created_at` | pk | none |
| `auth_user`, `auth_session`, `auth_account`, `auth_verification` | Better Auth core schema for the pinned version, table names prefixed `auth_` | as generated; `auth_session.token` unique | A, I |
| `people` | `kind` (`user` or `external`), `full_name`, `initials` (≤ 4), `role_title`, `office` (text, null), `email` (null), `default_rate_cents` (default 0), `is_admin`, `active`, `auth_user_id` (null, unique, fk `auth_user` on delete set null), `ready_seen_at`, timestamps | idx `(practice_id, kind, active)` | I |
| `categories` | `name`, `group_name`, `sort_order`, `archived` | unique `(practice_id, name)` | none |
| `templates` | `category_id`, `name`, `sort_order`, `reviewed_at`, `reviewed_by`, `archived`, timestamps | unique `(practice_id, category_id, name)` | none |
| `template_anchors` | `template_id` (cascade), `label`, `sort_order` | unique `(template_id, label)` | none |
| `template_steps` | `template_id` (cascade), `position`, `title`, `how_note`, `anchor_id` (null = opening date; fk restrict), `offset_value` (≥ 0), `offset_unit` (`days` or `months`), `owner_mode` (`lead` or `person`), `owner_person_id` (null), `is_deadline` | unique `(template_id, position)` deferrable | none |
| `clients` | `name`, `short_name`, `type` (`natural`, `natural_joint`, `legal`, `foreign_legal`), `tax_id` (9 digits, null), `city`, `contact_name`, `phone`, `email`, `dropbox_ref`, `client_since` (year), `name_search`, `created_by`, timestamps | idx `(practice_id, name_search)` | I |
| `matters` | `client_id` (restrict), `code`, `year`, `seq`, `category_id`, `template_id` (null), `title`, `title_search`, `status` (`active` or `archived`), `lead_person_id`, `counterparty`, `dropbox_ref`, `rate_cents` (null = no override), `opened_on`, `closed_on`, `created_by`, timestamps | unique `(practice_id, code)`; idx `(practice_id, status, category_id)`, `(practice_id, client_id)` | P |
| `matter_counters` | `year`, `last_seq` | pk `(practice_id, year)` | none |
| `matter_people` | `matter_id` (cascade), `person_id` | pk `(matter_id, person_id)` | none |
| `matter_anchor_dates` | `matter_id` (cascade), `label` (snapshot of the template anchor label), `value_on` (null) | unique `(matter_id, label)` | P |
| `chains` | `matter_id` (cascade), `name`, `template_id` (null), `version` (int, optimistic lock), `created_at` | idx `(matter_id)` | none |
| `actions` | `matter_id` (cascade), `chain_id` (null, cascade), `position` (null for standalone), `title`, `how_note`, `owner_person_id`, `due_on` (null), `is_deadline`, `due_source` (`template` or `manual`), `anchor_label` (null), `offset_value`, `offset_unit` (snapshot for recomputation), `status` (`open` or `done`), `done_at`, `done_by`, `created_by`, timestamps | idx `(practice_id, status, due_on)`, `(practice_id, owner_person_id, status, due_on)`, `(matter_id, chain_id, position)` | P |
| `events` | `matter_id` (cascade), `occurred_on`, `start_time`, `end_time` (both null or both set), `minutes` (0 to 1440), `kind` (enum, §3.1), `note` (≤ 10 000), `author_person_id`, `billable`, `rate_cents`, `source` (`composer` or `quick`), `source_action_id` (null, set null), `created_by`, timestamps | idx `(matter_id, occurred_on desc, start_time desc)`, `(practice_id, occurred_on)`; unique `(source_action_id, author_person_id, occurred_on)` where `source = 'quick'` | P |
| `event_links` | `event_id` (cascade), `url` (≤ 2 048), `label`, `kind` (`dropbox`, `email`, `other`) | idx `(event_id)` | P |
| `attachments` | `event_id` (cascade), `matter_id`, `client_id`, `file_name` (≤ 255), `mime_type` (sniffed), `size_bytes`, `sha256`, `storage_key` (unique), `uploaded_by`, `created_at` | idx `(event_id)`, `(practice_id)` | P |
| `invoices` | `client_id` (restrict), `external_number` (≤ 40), `issued_on`, `net_cents` (> 0), `vat_rate_bp` (default 2400), `gross_cents`, `note`, `created_by`, `created_at` | unique `(practice_id, external_number)`; idx `(practice_id, client_id)` | F |
| `payments` | `invoice_id` (cascade), `received_on`, `amount_cents` (> 0), `created_by`, `created_at` | idx `(practice_id, received_on)` | F |
| `audit_log` | `at`, `actor_person_id` (null = system), `action`, `entity_type`, `entity_id`, `client_id`, `matter_id`, `ip`, `request_id`, `meta` jsonb. **No foreign keys.** | idx `(practice_id, at desc)`, `(practice_id, client_id, at desc)`, `(practice_id, actor_person_id, at desc)`; triggers in §7 | I (actor, ip) |

### 3.1 Enumerations (stable keys in `packages/shared`, Greek labels in the catalogue)
- Event kinds: `note` Σημείωση · `call` Τηλεφωνική επικοινωνία · `meeting` Συνάντηση · `office_visit` Επίσκεψη σε υπηρεσία · `drafting` Σύνταξη εγγράφου · `opinion` Γνωμοδότηση · `service` Επίδοση · `document_received` Παραλαβή εγγράφου · `filing` Κατάθεση. Not editable in v1.
- Client types: `natural` Φυσικό πρόσωπο · `natural_joint` Φυσικά πρόσωπα · `legal` Νομικό πρόσωπο · `foreign_legal` Αλλοδαπό νομικό πρόσωπο.
- Invoice status is derived, never stored: `unpaid` Ανεξόφλητο (paid = 0) · `partial` Μερική είσπραξη (0 < paid < gross) · `paid` Εξοφλήθηκε (paid = gross).

### 3.2 Retention
| Data | Retention |
|---|---|
| Client, matter, event, step, file, invoice | until an admin deletes the client (§11.2). No automatic expiry in v1. |
| Audit log | 24 months, then deleted by `audit.retention` |
| Sessions | 12 hours idle; expired rows deleted daily |
| Password reset token | 60 minutes, single use |
| Invitation token | 7 days, single use |
| Rate-limit counters | in memory, at most 60 minutes |

## 4. Behaviour rules
These are the rules a builder must not guess. Pure functions live in `packages/shared/src/domain/` and are used by both web and API.

### 4.1 Σήμερα
- "Today" is the Athens civil date from the clock. Only steps with status `open`, a due date and an **active** matter appear.
- Εκπρόθεσμα: `due_on < today`, oldest first. Σήμερα: `due_on = today`. Επόμενες 4 ημέρες: `today < due_on ≤ today + 4`, by date.
- Scope `office` (default) or `me`. Grouping by owner (default; the signed-in user first, then by name), by matter, or flat. Grouping is done in the browser on one response.
- "Καταγράφηκαν σήμερα" lists events with `occurred_on = today` (scope-filtered), ordered by creation time, newest first, with my minutes and the office's minutes.
- Each row has a checkbox that completes the step; the toast offers "Αναίρεση" (reopen). The "Επόμενες 4 ημέρες" section is always a flat list.

### 4.2 One-click time (+15′, +30′)
`POST /actions/:actionId/quick-time` with 15 or 30. There is **one quick event per step, author and day**: the first click creates an event (`source = quick`, kind `note`, note = the step title, billable, author = caller, today); later clicks the same day add minutes to it. The row shows "καταγράφηκαν N′ σήμερα". A from–to range is entered through the composer.

### 4.3 Time and rates
- An event has either both `start_time` and `end_time` (then `minutes = end − start`, which must be 1 to 1 440) or neither (`minutes = 0`, except quick events).
- `rate_cents` is a snapshot taken when the event is created: the matter's `rate_cents` if set, otherwise the author's `default_rate_cents`. Later rate changes never alter existing events. Only an admin can change a user's rate, a matter's rate or an event's rate.
- Events authored by an external associate are non-billable with rate 0.
- Amount of an event = `round_half_up(minutes × rate_cents / 60)`; totals are sums of event amounts.

### 4.4 Templates and dates (open design issues 2 and 3)
- A template may define **named dates** (`template_anchors`, for example "Ημερομηνία θανάτου"). Each step is anchored either to the matter's opening date (`anchor_id` null) or to one named date, with an offset in days or months.
- When a matter is opened from a template that has named dates, the form shows one optional date field per named date.
- `instantiateTemplate(template, { openedOn, leadPersonId, anchorDates })` returns the steps: owner = the lead for `owner_mode = lead`, otherwise the named person; due date = base date + offset. Adding months clamps to the last day of the month. **Ordinary steps are rolled forward to Monday when they land on a Saturday or Sunday. Steps marked Προθεσμία are never rolled**: they show the exact computed date. Greek public holidays are not modelled (§14).
- A step anchored to a named date that was left empty gets **no due date** and is shown as "χωρίς ημερομηνία · συμπληρώστε «‹label›»". It does not appear on Σήμερα until it has a date.
- The named dates of a matter can be set or corrected later on the matter page. Open steps anchored to that date whose `due_source` is still `template` are recomputed; steps with a manually edited date and completed steps are left alone.
- The server computes the steps itself when a matter is opened; it does not accept steps from the client.
- **Reordering** (`moveStep`): moving a step exchanges its position with its neighbour. If both steps are ordinary, they also exchange due dates, so dates stay in sequence. **If either step is marked Προθεσμία, both keep their own dates.** A deadline date changes only by an explicit edit of the date field.
- Step editing is a draft in the browser. "Τέλος επεξεργασίας" sends the whole list of open steps in one `PUT`; the removal undo exists only until then. The request carries the chain `version`; a stale version is rejected with 409 and nothing is written.
- Seeded templates are stored with `reviewed_at = null`. An unreviewed template shows "Το πρότυπο δεν έχει ελεγχθεί ακόμη από δικηγόρο του γραφείου." in the new-matter preview and in Ευρετήριο. An admin marks a template reviewed; any later edit of its steps clears the mark (open design issue 1; the review itself is a human task, §11.4).

### 4.5 Matter codes
`Φ-<year>/<seq>`, `seq` zero-padded to 3 digits, per practice and year, allocated from `matter_counters` under a row lock in the same transaction as the insert. The year is the Athens year of the opening date. `GET /matters/next-code` is a preview and reserves nothing.

### 4.6 Logging an entry (open design issue 4)
**One way to pick a matter:** the combobox on Σήμερα (S-WEB-4). The header button "Νέα εγγραφή" navigates to `/today?log=1`, which opens that picker with focus in it. The separate "Σε ποιον φάκελο;" page (S-WEB-9) is not built. On a matter page the inline composer needs no picker.
- The composer creates the event, its links, an optional next step and an optional "mark this step done" in one transaction.
- The composer has an author field (default: me; options: active users and the matter's external associates) and a "Προθεσμία" checkbox on the next step. Both are additions to the prototype (§13).
- Files are uploaded after the event is saved, one request per file. A failed upload leaves the entry in place with "Το αρχείο δεν ανέβηκε" and a retry.
- An event can be edited or deleted by the user who created it or by an admin.
- An archived matter is read-only: new events, steps and uploads are rejected with 409 until it is reopened. A matter with open steps cannot be archived (409).
- The client card has no "Νέα εγγραφή" button (it led to the dropped S-WEB-9 page); logging starts from the matter or from Σήμερα.

### 4.7 Lookup (open design issue 5)
- **⌘K or Ctrl+K opens the lookup from anywhere**, including inside a field. It is matched on `event.code === "KeyK"`, so it works on the Greek layout (where the key yields "κ").
- **`/` opens the lookup when focus is not in a text field**; it is matched on `event.key === "/"`. Inside a field it types a slash.
- The header button "Πελάτης ή φάκελος" opens the same palette.
- Search covers clients (name, short name) and matters (code, title, client, category). It is accent-, case- and final-sigma-insensitive (`normalizeGreek`). It does not search timeline text.
- Results: at most 5 clients (names that start with the query first, then by name) and 6 matters (active before archived, then newest opening date). With an empty query: the 4 clients with the most recent events and up to 4 matters that have steps overdue or due today.
- **Possible duplicates** (Νέος πελάτης): checked from 4 typed characters. A client matches when its normalised name or short name contains the query, or when a query word of at least 4 characters is the start of a word in its name. At most 3 are shown. The hint never blocks saving.
- **Φάκελοι** lists active matters only. In the by-client view, clients that have no active matter are listed in a closing line "Πελάτες χωρίς ενεργό φάκελο", so every client is reachable from the register.

### 4.8 Small screens (open design issue 6)
Below 820 px the five navigation items collapse into a "Μενού" disclosure button (with account and sign-out). No page scrolls horizontally at 390 px. Σήμερα stacks the logged-today panel below the list with a jump link at the top.

### 4.9 Dark theme (open design issue 7)
Not built. `packages/ui-tokens` emits the light palette only and the app sets `color-scheme: light`.

## 5. API contract
- Source of truth: `packages/shared`. Every route is one entry in `packages/shared/src/routes.ts` (`method`, `path`, `auth: "public" | "user" | "admin"`, zod `params`, `query`, `body`, `response`). The Fastify routes are registered from these entries (`defineRoute`), `@fastify/swagger` emits OpenAPI from the same schemas, and `packages/api-client` is a typed fetch client derived from the same table (ADR-3).
- JSON only, except uploads (multipart) and downloads. Dates `YYYY-MM-DD`, times `HH:mm`, instants ISO 8601 UTC.
- **Errors:** RFC 9457 `application/problem+json`: `type`, `title`, `status`, `code` (stable, for example `matter.archived`), `requestId`, and `errors: [{ path, code }]` on validation failures. No stack traces, SQL or internal names. The web maps `code` to Greek text from the catalogue.
- **Pagination:** cursor-based (`cursor`, `limit`) on the timeline (default 50, max 100) and the audit log (fixed 100).
- **Auth levels:** every registered route requires a session unless marked `public`; `admin` routes also require `is_admin`.

Schema names below are exports of the listed file in `packages/shared/src/`.

| Method and path | Auth | Request | Response | File |
|---|---|---|---|---|
| `GET /health` | public | | `HealthResponse` | `common.ts` |
| `GET /config` | public | | `PublicConfigResponse` `{ demoMode, mailEnabled, version }` | `common.ts` |
| `ALL /auth/*` | public | Better Auth handler: sign-in, sign-out, request-password-reset, reset-password, change-password, get-session | Better Auth | `auth.ts` (input schemas) |
| `GET /me` | user | | `MeResponse` | `auth.ts` |
| `POST /me/ready-seen` | user | | 204 | `auth.ts` |
| `GET /me/export` | user | | `MyDataExport` | `privacy.ts` |
| `GET /practice/summary` | user | | `PracticeSummaryResponse` | `people.ts` |
| `GET /people` | user | | `PeopleListResponse` | `people.ts` |
| `GET /categories` | user | | `CategoryListResponse` | `taxonomy.ts` |
| `GET /templates` | user | `TemplateListQuery` | `TemplateListResponse` | `taxonomy.ts` |
| `GET /register` | user | `RegisterQuery` `{ groupBy, categoryId? }` | `RegisterResponse` | `matters.ts` |
| `GET /clients` | user | | `ClientListResponse` | `clients.ts` |
| `GET /clients/duplicates` | user | `ClientDuplicatesQuery` `{ name }` | `ClientDuplicatesResponse` | `clients.ts` |
| `GET /clients/:clientId` | user | | `ClientCardResponse` | `clients.ts` |
| `POST /clients` | user | `CreateClientRequest` | `ClientSchema` (201) | `clients.ts` |
| `PATCH /clients/:clientId` | user | `UpdateClientRequest` | `ClientSchema` | `clients.ts` |
| `GET /clients/:clientId/export` | admin | | `application/zip` | `privacy.ts` |
| `DELETE /clients/:clientId` | admin | `DeleteClientRequest` `{ confirmName }` | 204 | `privacy.ts` |
| `GET /matters/next-code` | user | | `NextCodeResponse` | `matters.ts` |
| `POST /matters` | user | `OpenMatterRequest` | `MatterOpenedResponse` (201) | `matters.ts` |
| `GET /matters/:matterId` | user | | `MatterPageResponse` | `matters.ts` |
| `PATCH /matters/:matterId` | user | `UpdateMatterRequest` | `MatterPageResponse` | `matters.ts` |
| `POST /matters/:matterId/archive` | user | | `MatterPageResponse` | `matters.ts` |
| `POST /matters/:matterId/reopen` | user | | `MatterPageResponse` | `matters.ts` |
| `PUT /matters/:matterId/anchor-dates` | user | `SetAnchorDatesRequest` | `MatterPageResponse` | `matters.ts` |
| `PUT /matters/:matterId/chains/:chainId/steps` | user | `ReplaceChainStepsRequest` | `ChainSchema` | `actions.ts` |
| `GET /matters/:matterId/events` | user | `TimelineQuery` | `TimelineResponse` | `events.ts` |
| `POST /matters/:matterId/events` | user | `CreateEventRequest` | `EventCreatedResponse` (201) | `events.ts` |
| `PATCH /events/:eventId` | user | `UpdateEventRequest` | `TimelineEventSchema` | `events.ts` |
| `DELETE /events/:eventId` | user | | 204 | `events.ts` |
| `POST /events/:eventId/attachments` | user | multipart field `file` | `AttachmentSchema` (201) | `attachments.ts` |
| `GET /attachments/:attachmentId/download` | user | | file bytes | `attachments.ts` |
| `DELETE /attachments/:attachmentId` | user | | 204 | `attachments.ts` |
| `GET /today` | user | `TodayQuery` `{ scope }` | `TodayResponse` | `actions.ts` |
| `POST /matters/:matterId/actions` | user | `CreateActionRequest` | `StepSchema` (201) | `actions.ts` |
| `PATCH /actions/:actionId` | user | `UpdateActionRequest` | `StepSchema` | `actions.ts` |
| `DELETE /actions/:actionId` | user | | 204 (standalone steps only) | `actions.ts` |
| `POST /actions/:actionId/complete` | user | | `StepSchema` | `actions.ts` |
| `POST /actions/:actionId/reopen` | user | | `StepSchema` | `actions.ts` |
| `POST /actions/:actionId/quick-time` | user | `QuickTimeRequest` `{ minutes: 15 or 30 }` | `QuickTimeResponse` | `actions.ts` |
| `GET /lookup` | user | `LookupQuery` `{ q }` | `LookupResponse` | `search.ts` |
| `GET /calendar` | user | `CalendarQuery` `{ from, to }` | `CalendarResponse` | `calendar.ts` |
| `GET /finance/statement` | user | | `FinanceStatementResponse` | `finance.ts` |
| `GET /invoices` | user | `InvoiceListQuery` `{ clientId? }` | `InvoiceListResponse` | `finance.ts` |
| `POST /invoices` | user | `RecordInvoiceRequest` | `InvoiceSchema` (201) | `finance.ts` |
| `DELETE /invoices/:invoiceId` | admin | | 204 | `finance.ts` |
| `POST /invoices/:invoiceId/payments` | user | `RecordPaymentRequest` | `InvoiceSchema` | `finance.ts` |
| `DELETE /payments/:paymentId` | admin | | 204 | `finance.ts` |
| `POST /categories` | admin | `CreateCategoryRequest` | `CategorySchema` (201) | `admin.ts` |
| `PATCH /categories/:categoryId` | admin | `UpdateCategoryRequest` | `CategorySchema` | `admin.ts` |
| `POST /templates` | admin | `SaveTemplateRequest` | `TemplateSchema` (201) | `admin.ts` |
| `PUT /templates/:templateId` | admin | `SaveTemplateRequest` | `TemplateSchema` | `admin.ts` |
| `POST /templates/:templateId/review` | admin | | `TemplateSchema` | `admin.ts` |
| `DELETE /templates/:templateId` | admin | | 204 (archives) | `admin.ts` |
| `GET /users` | admin | | `UserListResponse` | `admin.ts` |
| `POST /users` | admin | `InviteUserRequest` | `UserSchema` (201) | `admin.ts` |
| `PATCH /users/:personId` | admin | `UpdateUserRequest` | `UserSchema` | `admin.ts` |
| `POST /users/:personId/resend-invite` | admin | | 204 | `admin.ts` |
| `DELETE /users/:personId` | admin | | 204 (removes credentials, §11.2) | `privacy.ts` |
| `POST /externals` | admin | `SaveExternalRequest` | `PersonSchema` (201) | `admin.ts` |
| `PATCH /externals/:personId` | admin | `SaveExternalRequest` | `PersonSchema` | `admin.ts` |
| `GET /audit` | admin | `AuditQuery` `{ clientId?, actorId?, from?, to?, cursor? }` | `AuditListResponse` | `audit.ts` |

**Route keys** (`routes.<key>` in `packages/shared/src/routes.ts`), in the order of the table above: `health`, `config`, `me`, `meReadySeen`, `meExport`, `practiceSummary`, `peopleList`, `categoriesList`, `templatesList`, `register`, `clientsList`, `clientDuplicates`, `clientCard`, `clientCreate`, `clientUpdate`, `clientExport`, `clientDelete`, `matterNextCode`, `matterOpen`, `matterPage`, `matterUpdate`, `matterArchive`, `matterReopen`, `matterAnchorDates`, `chainReplaceSteps`, `timeline`, `eventCreate`, `eventUpdate`, `eventDelete`, `attachmentUpload`, `attachmentDownload`, `attachmentDelete`, `today`, `actionCreate`, `actionUpdate`, `actionDelete`, `actionComplete`, `actionReopen`, `actionQuickTime`, `lookup`, `calendar`, `financeStatement`, `invoicesList`, `invoiceRecord`, `invoiceDelete`, `paymentRecord`, `paymentDelete`, `categoryCreate`, `categoryUpdate`, `templateCreate`, `templateSave`, `templateReview`, `templateArchive`, `usersList`, `userInvite`, `userUpdate`, `userResendInvite`, `userRemove`, `externalCreate`, `externalUpdate`, `auditList`.

### 5.0 Web routes
| Path | Screen | Wave |
|---|---|---|
| `/signin`, `/forgot-password`, `/reset-password?token=` | S-WEB-1, S-WEB-18 | 1 |
| `/ready` | S-WEB-2 | 1 |
| `/today` (`?log=1` opens the matter picker) | S-WEB-3, S-WEB-4 | 1 (`?log=1` in 2) |
| `/register` | S-WEB-6 | 1 |
| `/clients/<clientId>` | S-WEB-7, S-WEB-22 | 1 |
| `/clients/new?name=` | S-WEB-10 | 2 |
| `/matters/<matterId>` (`?opened=1` shows the notice and starts in step edit mode) | S-WEB-8, S-WEB-12 | 1 (`?opened=1` in 2) |
| `/matters/new?clientId=` | S-WEB-11 | 2 |
| `/calendar`, `/finance`, `/settings?tab=` | S-WEB-13 to S-WEB-16, S-WEB-19 | 3 |
| `/account` | S-WEB-17 | 1 |
| `/legal/terms`, `/legal/privacy`, `/legal/cookies` | S-WEB-20 | 3 |

### 5.1 Rate limits (`@fastify/rate-limit`, in-process store, ADR-6)
| Scope | Limit | Key | Result |
|---|---|---|---|
| Sign-in | 5 failed attempts per 15 minutes | email + IP | 429 with `Retry-After` |
| Password reset request | 3 per hour | email + IP | 429 |
| Client export | 5 per hour | person | 429 |
| Any authenticated request | 300 per minute | person | 429 |

`trustProxy` is set to the Caddy network range from `TRUST_PROXY`, never `true`.

### 5.2 Field limits (enforced by the zod schemas)
| Field | Limit |
|---|---|
| Event note | 1 to 10 000 characters |
| Matter title, step title | 1 to 300 |
| Step "Πώς" note | ≤ 1 000 |
| Client name | 1 to 200; short name ≤ 60 |
| Counterparty, contact name, role title | ≤ 300 |
| ΑΦΜ | exactly 9 digits when present |
| Email | ≤ 254, valid format |
| Phone, city | ≤ 60 |
| Dropbox reference | ≤ 500 |
| Link URL | ≤ 2 048; schemes `https`, `http`, `message` only; at most 10 links per event |
| Invoice external number | 1 to 40 |
| Category and template name | 1 to 120 |
| Template | at most 30 steps and 5 named dates |
| Lookup query | ≤ 100 |
| JSON request body | ≤ 1 MB |

## 6. Auth, session and permissions
- **Library:** Better Auth, self-hosted, Postgres through the Drizzle adapter, mounted as a catch-all on `/auth/*`. The builder verifies option names against the current docs before coding (`disableSignUp`, `minPasswordLength`, `resetPasswordTokenExpiresIn`, `revokeSessionsOnPasswordReset`, `password.hash/verify`, `session.expiresIn/updateAge`, `trustedOrigins`).
- **No sign-up.** The sign-up endpoint is disabled. Users exist only through the seed or an admin invitation.
- **Passwords:** 12 to 128 characters, hashed with **Argon2id** (`@node-rs/argon2`, memory 19 MiB, 2 iterations, parallelism 1) through Better Auth's custom hash hooks (ADR-5).
- **Session:** opaque token in a cookie: `HttpOnly`, `SameSite=Lax`, `Path=/`, host-only, `Secure` in production. Stored in `auth_session`. Idle timeout 12 hours (`expiresIn` 12 h, `updateAge` 1 h). Password reset and password change revoke the user's other sessions.
- **CSRF:** SameSite=Lax plus an `Origin` check: any request with a method other than GET, HEAD or OPTIONS whose `Origin` is not in `CORS_ORIGINS` is rejected with 403 before the handler runs. A request that carries a cookie but no `Origin` is rejected as well; a request with neither (a non-browser client) goes on to normal authentication.
- **Recovery:** "Ξεχάσατε τον κωδικό;" sends a single-use link valid 60 minutes. The response is the same whether or not the email exists.
- **Invitation:** an admin creates a user; the user receives a single-use link valid 7 days and sets a password. Receiving the link is the proof of the mailbox; there is no separate email verification step.
- **Mail disabled:** when `SMTP_URL` is empty, `GET /config` reports `mailEnabled: false`, the forgot-password page tells the user to contact the office's admin, and invitations answer 409 `mail.disabled`. `node dist/cli/set-password.js <email>` (password read from stdin) is the operator fallback.
- **AuthContext:** `{ personId, practiceId, isAdmin, authUserId }`, resolved from the session; a person with `active = false` is treated as signed out.

### 6.1 Permissions
| Capability | User | Admin |
|---|---|---|
| Read every client, matter, event, step, file, calendar and financial view | yes | yes |
| Create and edit clients, matters, events (own), steps, links, uploads, recorded invoices, payments | yes | yes |
| Edit or delete another user's event; change any rate; delete invoices and payments | no | yes |
| Categories, templates, users, externals, access log | read (no access log) | yes |
| Client export, client deletion, user removal | no | yes |

The last active admin cannot be demoted, deactivated or removed. An admin cannot deactivate themself.

## 7. Audit log
- **What is recorded, one row each:** every detail read (client card, matter page, timeline page, attachment download), every aggregate view (Σήμερα, Φάκελοι, lookup, calendar, finance; `action = view`, `entity_type` = the view name), every write (create, update, delete, complete, reopen, archive, quick time, upload), every export and deletion, sign-in, failed sign-in, sign-out, and every admin action.
- **Row content:** time, actor, action, entity type and id, client id, matter id, IP, request id, and `meta` with changed **field names** and counts only. No names, titles, note text, search terms or attempted passwords. A failed sign-in stores the IP and nothing about the attempted account.
- **Fail closed:** a write is audited in the same transaction. A read is audited before the response is sent; if the audit insert fails, the request fails with 500 and returns no data.
- **Immutability:** a trigger rejects every `UPDATE`. A trigger rejects `DELETE` of rows younger than 24 months. There is no API to change or delete audit rows. Client deletion does not remove audit rows.
- **Viewer:** `GET /audit` (admin), newest first, filter by client, actor and date range, 100 rows per page. Shown in Ευρετήριο › Καταγραφή πρόσβασης.

## 8. File storage
- **Driver:** `STORAGE_DRIVER=s3` (Garage, production), `fs` (a local directory; development, tests and e2e only; refused in production) or `off` (uploads answer 503 `storage.unavailable`; health reports `"storage":"off"`). Default: `s3` when `S3_ENDPOINT` is set, otherwise `off`.
- **Limits:** 20 MB per file (`UPLOAD_MAX_BYTES`); 10 files per event; 5 GiB per practice (`STORAGE_QUOTA_BYTES`).
- **Allowed types, decided from the bytes, not the extension** (`file-type`): PDF; DOCX, XLSX, PPTX; legacy Office and Outlook files (compound file: DOC, XLS, PPT, MSG); JPEG; PNG; and plain text limited to the extensions `.txt` and `.eml` when the content is valid UTF-8 without NUL bytes. Everything else is rejected with 415.
- **Integrity:** files are stored byte-identical and their SHA-256 is recorded. Images are **not** re-encoded and metadata is not stripped, because an attachment may be evidence (ADR-7).
- **Keys:** `p/<practice_id>/c/<client_id>/m/<matter_id>/<attachment_id>`. No file names in keys. The original name is kept in the database with path separators and control characters removed.
- **Download:** only through `GET /attachments/:id/download`, with a session, streamed by the API with `Content-Disposition: attachment` (RFC 5987 `filename*` for Greek names), the stored content type and `X-Content-Type-Options: nosniff`. Each download is audited. Garage is never exposed and no signed URL is issued.
- **Deletion:** deleting an attachment, an event or a client removes the objects as well as the rows.
- **Links:** Dropbox and email references are stored URLs (`event_links`) or a Dropbox path on the client and the matter (`dropbox_ref`; a path is opened as `https://www.dropbox.com/home/<path>`). Nothing is fetched from Dropbox.

## 9. Seed data
- Command: `pnpm db:seed` locally, `node dist/seed.js` in the api container. Steps are files in `apps/api/src/seed/steps/`, run in name order.
- **Content:** exactly the prototype's `DATA` object (`.forge/design/web/selected/prototype/index.html`): practice "Θεοδωρίδου & Συνεργάτες", 6 users (Μαρία Θεοδωρίδου is the admin), 5 external associates, 13 categories in 5 groups, 9 templates with 39 steps (offsets, default owners, deadline flags and "Πώς" notes from the prototype's template block), 11 clients, 18 matters (13 active, 5 archived) with their codes, 37 events, 33 steps (30 open, 3 done) in their chains, 16 Dropbox links, and 10 uploaded placeholder files (wave 2; one small valid PDF and one small valid DOCX stored under the prototype's file names).
- **Additions to the prototype data:** the template "Αποδοχή κληρονομιάς" gets the named date "Ημερομηνία θανάτου" and its step "Δήλωση φόρου κληρονομιάς (myPROPERTY)" is anchored to it with +6 months (its own "Πώς" note says so). Matter Φ-2026/045 (Nordwind) gets a rate override of €180 per hour. Finance: the 7 prototype invoices with their payments (Α-0405 partly paid: €2 000,00 received three days before the reference day) plus 4 older paid invoices (Α-0352, Α-0358, Α-0364, Α-0371) so that six months of receipts exist.
- **Relative dates:** every seed date is stored as a day offset from the prototype's "today" (14/12/2026) and written as `seed day + offset`. Therefore on the day of seeding Σήμερα shows 2 overdue, 6 for today and 11 for the next four days, whatever the date. Matter codes keep the prototype's sequence numbers; the year in the code is the year of the shifted opening date, and `matter_counters` is set accordingly.
- **Finance figures are computed, not copied.** The prototype's finance tables were typed by hand and do not follow from its 37 events. With the seed on 14/12/2026 the statement shows: December 19 ώ 50′ billable worth €2.309,17, non-billable 0′, receipts €5.844,00, outstanding €7.647,20 with VAT.
- **Users and passwords:** all six users get the password from `SEED_USER_PASSWORD` (at least 12 characters; the seed refuses to run without it). No password is written in the repository. The sign-in form is never prefilled.
- **Guards:** the seed refuses to run when the practice already has clients, unless `--reset` is given; `--reset` deletes all business data and re-seeds, and is refused unless `DEMO_MODE=true`.
- **Demo marker:** with `DEMO_MODE=true` every signed-in page shows "Περιβάλλον επίδειξης: μην καταχωρίζετε πραγματικά στοιχεία πελατών."

## 10. Internationalisation and formats
- One locale in v1: `el`. `<html lang="el">`. next-intl without locale routing. All UI text comes from `apps/web/messages/el/<namespace>.json`; no Greek literal appears in a `.tsx` file. An English catalogue can be added later without touching components; it is not delivered in v1.
- Formats (`packages/shared/src/domain/format.ts`): dates `dd/mm/yyyy` (short `dd/mm`), 24-hour times, `1.234,50 €`, durations `1 ώ 15′`, hours `19,83 ώ`. Money input accepts Greek notation (`1.200,00`).
- The API answers with stable codes, not sentences. Mail templates (Greek) live in `apps/api/src/modules/mail/templates/el/`.
- Time zone: Europe/Athens for every civil date.

## 11. Security and GDPR
### 11.1 Controls delivered in v1
- Transport: TLS at Caddy with HSTS; `Secure` cookies in production.
- Web headers: CSP with a per-request nonce (`script-src 'self' 'nonce-…'`, `connect-src 'self' <API origin>`, `frame-ancestors 'none'`, no third-party origins), plus Caddy's `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`. The app makes no request to any third party: system fonts, no analytics, no error tracker, no CDN.
- API: `@fastify/helmet`, strict CORS, Origin check, default-deny auth, zod validation on every input, parameterised queries only, rate limits (§5.1), body limit 1 MB (uploads 20 MB; Caddy 25 MB).
- Secrets only from environment variables, parsed by zod at boot. In production the API refuses to start with a missing variable, an `AUTH_SECRET` shorter than 32 characters or equal to the `.env.example` value, `FIXED_NOW` set, or `STORAGE_DRIVER=fs`.
- Cookies: the session cookie only. No consent banner is needed and none is shown; `/legal/cookies` says so.

### 11.2 Data-subject rights
| Right | How |
|---|---|
| Access and portability (a client) | Admin downloads `GET /clients/:id/export`: a ZIP with `client.json` (client, matters, people, steps, events, links, invoices, payments, attachment metadata), `access-log.json` (audit rows for that client) and `files/<matter code>/<file name>`. |
| Erasure (a client) | Admin deletes the client after typing its exact name. Removes the client, its matters, steps, events, links, attachments (rows and objects), invoices and payments. One audit row remains with the client id and row counts, without the name. The practice's accounting system remains the record for tax documents. |
| Access (a staff user) | `GET /me/export`: own profile and own audit entries. |
| Erasure (a staff user) | Admin removes the user: login credentials, sessions and email are deleted and the person is set inactive. The name stays on authored entries, which are the practice's business record. |
| Rectification | Clients, matters, events and people are editable. |

### 11.3 Roles, lawful basis, DPIA
- Controller: the law office. Processor: the hosting operator. The office's clients and third parties named in matters are the data subjects.
- Matter notes and files can contain special-category data. The controller's basis is Art. 6(1)(b) and (f) and Art. 9(2)(f) GDPR (legal claims). This is stated in `/legal/privacy` and must be confirmed by the controller.
- DPIA: not triggered by the demo, which holds fictional data only. A DPIA screening by the controller is a precondition for real data (§11.4).

### 11.4 Before any real client data (manual, not acceptance criteria)
1. A lawyer reviews the 9 templates (step order, "Πώς" notes, deadlines) and marks them reviewed.
2. Commercial agreement and IP ownership settled (DEFINE risk 1).
3. Data-processing agreement signed; subprocessor list fixed (`docs/dpa-template.md`, `docs/subprocessors.md`).
4. EU-owned host chosen; disk encryption at rest on the VPS; encrypted off-host backups (`AGE_RECIPIENT`, `RCLONE_REMOTE`) and one passed restore drill.
5. EU mail provider for `SMTP_URL`.
6. DPIA screening; the bar association asked about cloud storage of client files.
7. Decision on malware scanning of uploads; external security review against OWASP ASVS level 1.
8. The accountant confirms that recording invoices sits outside the myDATA obligation.
9. Name and trademark check (Nomodesk is rated risky).
10. `DEMO_MODE=false` and a fresh database.

## 12. Platform matrix, baseline, NFRs, delivery
### 12.1 Platform matrix
| Capability | Web | Mobile | Notes |
|---|---|---|---|
| All v1 features | yes, responsive from 390 px | none | No native app and no Expo project (fixed decision 1). Expo Go compatibility: not applicable; no development build is needed. |
| Browsers | Safari and Chrome, current and previous major, on macOS and iOS | | E2E runs on Chromium; a smoke journey also runs on WebKit. |
| Keyboard shortcuts | ⌘K / Ctrl+K, `/`, Ctrl/⌘+Enter | | Layout-independent (§4.7) |
| File upload | browser file input | | No camera capture |
| Offline | no | | |

### 12.2 Baseline product checklist
| Item | In v1? | AC / reason excluded |
|---|---|---|
| Sign-up | no | Single practice, no sign-up (DEFINE scope; fixed decision 2). AC-AUTH-6 proves it is closed. |
| Sign-in · **sign-out** | yes | AC-AUTH-1, AC-AUTH-2, AC-AUTH-4, AC-ACCT-1 |
| Password recovery | yes | AC-AUTH-7 to AC-AUTH-9, AC-AUTH-13, AC-AUTH-18 |
| Email verification | by invitation | The set-password link proves the mailbox: AC-ADMIN-6 |
| Account settings | yes | AC-ACCT-2, AC-ACCT-3 |
| Account deletion · data export (GDPR) | yes | AC-ADMIN-12 (staff user), AC-GDPR-6 (own data), AC-GDPR-1 to AC-GDPR-5 (client) |
| Roles and permissions | yes | AC-PERM-1 to AC-PERM-5, AC-ADMIN-1 |
| Tenant isolation | no | Fixed decision 2. Hedge only: AC-DATA-1. |
| Empty / loading / error states · 404 / 500 | yes | AC-UX-1 to AC-UX-4, AC-TODAY-3, AC-CLIENT-2, AC-MATTER-7, AC-NEWC-1, AC-LOOKUP-6, AC-NEWM-4 |
| Legal pages (terms, privacy, cookies) | yes | AC-LEGAL-1, AC-LEGAL-2 |
| Transactional emails | yes | AC-MAIL-1, AC-ADMIN-6 |
| Admin audit log | yes | AC-AUDIT-1 to AC-AUDIT-10, AC-ADMIN-11 |
| Local run (`pnpm dev`) and README quickstart | yes | AC-SCAF-5 |

### 12.3 Non-functional requirements (each line maps to an AC)
| NFR / limit | Target | AC |
|---|---|---|
| p95 server latency of `/today`, `/register`, `/clients/:id`, `/matters/:id` on seeded data | ≤ 300 ms | AC-NFR-1 |
| Authenticated request rate | 300 per minute per person | AC-NFR-2 |
| JavaScript transferred | ≤ 250 kB on `/signin`, ≤ 450 kB on `/today` (compressed) | AC-NFR-3 |
| Safari engine | smoke journey passes on WebKit | AC-NFR-4 |
| Time to the magic moments | client card ≤ 3 clicks and ≤ 10 s after first sign-in; Σήμερα ≤ 3 s after sign-in; lookup to client card ≤ 3 s; stepped new matter in 3 clicks and 1 field | AC-MAGIC-1 to AC-MAGIC-4 |
| Lighthouse on `/signin` | performance, accessibility, best practices ≥ 90 | gate step `lighthouse` (`e2e/lighthouse.mjs`); backed by AC-NFR-3 and AC-A11Y-2 |
| WCAG 2.2 AA | zero axe violations on every screen; keyboard models as designed | AC-A11Y-1 to AC-A11Y-4, AC-LOOKUP-7, AC-CAL-2, AC-STEP-2, AC-STEP-4 |
| Small screens | no horizontal scroll at 390 px; all destinations reachable | AC-RESP-1 to AC-RESP-3, AC-NAV-2 |
| Sign-in attempts | 5 failures per 15 minutes per email and IP | AC-AUTH-3 |
| Password reset requests | 3 per hour per email and IP | AC-AUTH-13 |
| Client exports | 5 per hour per person | AC-GDPR-9 |
| Session idle timeout | 12 hours | AC-AUTH-5 |
| Password length | 12 to 128 characters | AC-AUTH-10 |
| Reset link lifetime | 60 minutes, single use | AC-AUTH-8, AC-AUTH-9 |
| Invitation lifetime | 7 days, single use | AC-ADMIN-6 |
| Upload size | 20 MB per file | AC-FILE-2 |
| Upload types | allow-list by content | AC-FILE-3, AC-FILE-4 |
| Files per event | 10 | AC-FILE-6 |
| Storage quota | 5 GiB per practice | AC-FILE-5 |
| JSON body size | 1 MB | AC-SEC-5 |
| Field lengths (§5.2) | as listed | AC-LIM-1 |
| Links per event, URL length and scheme | 10; 2 048; https, http, message | AC-DOM-13, AC-LINK-2 |
| Timeline page size | 50 default, 100 maximum | AC-MATTER-2 |
| Audit page size | 100 | AC-AUDIT-8 |
| Audit retention | 24 months | AC-AUDIT-2, AC-AUDIT-9 |
| Calendar range | 62 days | AC-CAL-6 |
| Lookup results | 5 clients and 6 matters; query ≤ 100 characters | AC-LOOKUP-8 |
| One-click time | 15 or 30 minutes; one event per step, author and day | AC-TIME-2, AC-TIME-3 |
| Matter code uniqueness under concurrency | no duplicates | AC-NEWM-7 |
| Security baseline · weak secrets rejected in production | as §11.1 | AC-SEC-1 to AC-SEC-8, AC-PERM-1 |
| Production environment wiring | every required variable reaches the api service | AC-OPS-1 |
| Backups RPO 24 h / RTO 2 h · restore drill | required before real data, not for the demo | AC-OPS-2 (later) |
| Crash-free rate (mobile) | not applicable | no mobile app |

### 12.4 Delivery
- **CI mode:** off (as in `.forge/state.json`). The local `full` gate is the authority until CI is switched on; Linux remains the reference platform.
- **Tests:** tests-first files carry the AC ids and live in `apps/api/test/ac/`, `apps/web/test/ac/`, `packages/shared/test/ac/`, `packages/repo-checks/test/` and `e2e/tests/`. Builder tests are co-located next to the source and carry no AC id. Unless a criterion says otherwise, tests run with `FIXED_NOW=2026-12-14T09:00:00+02:00` and the demo seed.
- **Waves:**

| Wave | Demonstrable outcome | Cards | L / M | High risk |
|---|---|---|---|---|
| 0 Scaffold | `pnpm dev` runs web and api; health, error model, default-deny, schema, contract, tokens and shell are in place | T-1 to T-5 | 3 / 2 | T-2, T-3, T-5 |
| 1 First look (**design direction check**) | Sign in on seeded data: Σήμερα with one-click time, Φάκελοι, client card, matter page with timeline and steps; audit log running | T-6 to T-14 | 1 / 8 | T-6, T-7, T-11 |
| 2 Daily work | Log entries with time, links and files; lookup palette; new client; new matter from a template; step editing | T-15 to T-21 | 3 / 4 | T-16 |
| 3 Office and compliance | Ημερολόγιο, Οικονομικά, Ευρετήριο with admin functions, client export and deletion, legal pages, production wiring | T-22 to T-29 | 1 / 7 | T-23, T-24, T-28 |

- **Parallelism:** up to 3 builders in every wave. Wave 0: T-1, then T-2 and T-3, then T-4 and T-5. Later cards depend only on earlier waves, except T-10 (after T-6), T-16 (after T-15), T-20 (after T-19 and T-21) and T-24 (after T-22).
- **Direction check:** after wave 1 the built screens are shown to the user; wave 2 UI cards start only after his answer (DECISION.md).
- **Budget levers, if 39.4 M is too much:** (a) defer the template and category editors in Ευρετήριο to a change request and ship that screen read-only with user management only (T-27 L → M, T-23 smaller: about −2 M); (b) defer the week view and month navigation (T-25: about −0.5 M); (c) defer the WebKit smoke and the bundle budget. None of these changes the wave 1 direction check.
- **Expo Go flags:** none; there is no mobile app.

## 13. Screens: additions and exclusions against SCREENS.md
**Added by this spec** (built from existing components and tokens; no new visual language):
| Id | Screen | Why |
|---|---|---|
| S-WEB-17 | Ο λογαριασμός μου (`/account`): profile, change password, download my data, sign out, links to legal pages | baseline: account settings, sign-out |
| S-WEB-18 | Forgot password and set new password (`/forgot-password`, `/reset-password`) | baseline: recovery, invitation |
| S-WEB-19 | Ευρετήριο › Καταγραφή πρόσβασης (admin tab) | fixed decision 10 |
| S-WEB-20 | Legal pages (`/legal/terms`, `/legal/privacy`, `/legal/cookies`) | baseline |
| S-WEB-21 | 404 and error pages | baseline |
| S-WEB-22 | Client "Διαχείριση δεδομένων" section on the client card: export, delete with typed confirmation (admin) | fixed decision 10 |

**Additions inside designed screens:** author field and "Προθεσμία" checkbox in the composer; "Προθεσμία" checkbox in step editing; named-date fields on Νέος φάκελος and on the matter page; "not yet reviewed" notice on templates; "Καταγραφή είσπραξης" on an invoice row; month navigation on Ημερολόγιο; "Μενού" button below 820 px; demo-environment notice; edit forms for client and matter details; archive and reopen on the matter page.

**Excluded:**
| Screen or state | Reason |
|---|---|
| S-WEB-1 "demo credentials prefilled" | A prefilled password on a public page is an open door. The form is empty; credentials are handed over separately. |
| S-WEB-9 (a and b) | Open design issue 4: one way to pick a matter. The header button opens the Σήμερα picker (AC-TL-7). |
| iCal line on S-WEB-16c | Fixed decision 7. |

## 14. Decisions (ADR log)
| # | Decision | Alternatives | Why | Revisit when |
|---|---|---|---|---|
| ADR-1 | Single practice with `practice_id` on every business table and one seeded practice | Full multi-tenancy; no tenant column | User ruling; the column makes a later retrofit a migration of auth and tests, not of the schema | It becomes a product |
| ADR-2 | Authenticated screens are client-rendered and call the API from the browser with a host-only cookie on the API domain | Next server-side fetching with a parent-domain cookie; a same-origin proxy | Keeps the scaffold's two-domain Caddy and deploy scripts unchanged; no cookie shared across subdomains; no SEO need | Public pages need server data |
| ADR-3 | `packages/api-client` is derived from the route table in `packages/shared`, not generated from OpenAPI | OpenAPI code generation | Web and API cards of the same wave build in parallel against one frozen contract with no generation step; OpenAPI is still emitted for documentation | A second consumer (mobile, partner API) appears |
| ADR-4 | The whole v1 schema is one migration in wave 0 | A migration per feature wave | Parallel worktrees cannot share the drizzle journal; the model is specified here | Never for v1; later changes are follow-up migrations |
| ADR-5 | Argon2id for passwords instead of Better Auth's default scrypt | Keep scrypt | First choice of current OWASP guidance; fixed decision 10 asks for a current algorithm | — |
| ADR-6 | Rate-limit counters in process memory | Postgres or Redis store | One api instance; counters lost on restart are acceptable | A second api instance |
| ADR-7 | Uploaded files are stored byte-identical; images are not re-encoded (deviation from stack-api) | Re-encode with sharp to strip EXIF | A lawyer's attachment may be evidence; altering it or dropping metadata is wrong. Mitigation: download-only, nosniff, allow-list | — |
| ADR-8 | Downloads are streamed by the API; no signed URLs and no public storage endpoint (deviation from stack-api) | Presigned Garage URLs | Every download is authenticated and audited; one fewer public surface | Files grow beyond tens of MB |
| ADR-9 | `fs` storage driver for development, tests and e2e; Garage in production | Garage everywhere; filesystem volume in production | The test compose file has only Postgres; production keeps the scaffold's backup and restore path | — |
| ADR-10 | Deadline steps are never rolled to a working day and keep their date on reorder | Roll everything; pin nothing | A proposed deadline must be plain arithmetic on the legal event; shifting it silently is the dangerous error | Holiday calendar and procedure-specific rules are added |
| ADR-11 | Event kinds are a fixed enumeration | Admin-editable table | No editing screen was designed; nine kinds cover the prototype | Maria asks for her own kinds |
| ADR-12 | Finance figures are computed from events and payments; the prototype's typed totals are not reproduced | Seed aggregate tables | A demo whose totals do not follow from its entries would be caught in the first session | — |
| ADR-13 | Archived matters are read-only and a matter with open steps cannot be archived | Allow both | Keeps Σήμερα and the archive consistent without hidden steps | Users find it obstructive |
| ADR-14 | No prefilled credentials; seeded users get `SEED_USER_PASSWORD` | Prefill as in the prototype | Security baseline applies to the demo | — |

## 15. Risks and mitigations
| Risk | Mitigation |
|---|---|
| Template content is wrong in law | Unreviewed notice on every seeded template; review is item 1 of §11.4; dates are labelled as proposals |
| Design not seen by the user | Wave 1 is exactly the screens he needs to judge; wave 2 UI waits for his words |
| Cost: 39.4 M tokens for an unpaid demo | Levers in §12.4; settle the commercial model before wave 2 |
| Real data entered into the demo | `DEMO_MODE` notice on every page; §11.4 checklist; `.example` mail domains in the seed |
| Better Auth API differs from what this spec names | T-6 verifies against current docs first; T-6 owns the only wave 1 migration slot if the auth tables need a correction |
| `/` or ⌘K behaves differently on a Greek Mac keyboard | Two independent triggers plus a button; the criteria simulate the Greek layout; one manual check on a Mac during the direction check |
| Audit volume | Tens of users, hundreds of rows a day; indexed; 24-month purge |
| Two domains must be same-site | Stated in §2.2 and in the deploy notes; the smoke test signs in through both hosts |

## 16. Assumptions and exclusions
**Assumptions**
1. The demo runs on a VPS with two subdomains of one domain and the `storage` compose profile enabled.
2. SMTP may be absent on the demo; password recovery and invitations then show the "contact your admin" path.
3. Opening date of a new matter is the day it is created.
4. A step owner is always a user with login; external associates can author events and be listed on a matter, not own steps.
5. VAT on recorded invoices defaults to 24 % and is stored per invoice.
6. The user who logs an event may name another person as its author; the audit log keeps who entered it.

**Exclusions (v1)**
Everything in fixed decision 7; multi-tenancy and sign-up; issuing, numbering or sending invoices; invoices per matter; editing event kinds; timeline full-text search; Greek public holidays and working-day offsets in templates; notifications and reminders by email; deleting a single matter (only whole-client deletion); malware scanning; encryption at rest inside the application (it is a hosting precondition, §11.4); automated backup tests in the gate; English UI; per-user visibility rules; drag-and-drop reordering.

## 17. Environment variables
All are listed in `.env.example` and passed explicitly to the service in `docker/compose.prod.yml`.

| Variable | Service | Purpose |
|---|---|---|
| `NODE_ENV`, `HOST`, `PORT`, `APP_VERSION`, `LOG_LEVEL` | api | runtime |
| `DATABASE_URL` or `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE` | api | database |
| `AUTH_SECRET` | api | session signing (≥ 32 characters) |
| `PUBLIC_WEB_URL`, `PUBLIC_API_URL`, `CORS_ORIGINS`, `TRUST_PROXY` | api | origins and proxy range |
| `SMTP_URL`, `MAIL_FROM` | api | mail (optional) |
| `STORAGE_DRIVER`, `STORAGE_FS_DIR`, `STORAGE_QUOTA_BYTES`, `UPLOAD_MAX_BYTES`, `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE` | api | attachments |
| `AUDIT_RETENTION_MONTHS` | api | default 24 |
| `DEMO_MODE`, `SEED_USER_PASSWORD` | api | demo notice, seed |
| `FIXED_NOW` | api | tests only; refused in production |
| `NEXT_PUBLIC_API_URL` (build time), `API_INTERNAL_URL`, `APP_VERSION` | web | API origin |
