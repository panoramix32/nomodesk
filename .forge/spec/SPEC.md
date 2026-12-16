# SPEC — Nomodesk v1.0.0  ·  Gate G3

> Sources: `.forge/brief/DEFINE.md` (G1), `.forge/design/DECISION.md` (G2), `.forge/design/web/selected/` (README, SCREENS, tokens, prototype), `.forge/DECISIONS.md`, the fixed decisions in the G3 brief. Where this spec and the prototype disagree, this spec wins and the difference is listed in §13 or §14.

## 1. Summary for sign-off
- **What exists after v1:** a Greek, responsive web application for one small law office. Sign-in, Σήμερα (every step due across all matters, one-click time), Φάκελοι (register by client or legal category), the client card (all matters, last event, next step), the matter page (timeline, steps, people, time), a composer for timeline entries with time, links and uploaded files, new client, new matter opened from a procedure template, step editing, the lookup palette, Ημερολόγιο (month and week) with an iCal feed for Mac Calendar, Οικονομικά (billable time, recorded invoices, receipts), Ευρετήριο (categories, templates, users, rates, externals, access log), client export and deletion, and legal pages.
- **For whom:** one practice, 5 to 10 users on Mac browsers. One admin role. External associates are records without login.
- **Deliverable:** a working application with login and database, seeded with the prototype's fictional data (11 clients, 18 matters, 37 events, 33 steps), dates relative to the day of seeding. **Not cleared for real client data** (§11.4 lists what must happen first).
- **Full scope, no cuts.** The user decided on 14 Dec 2026, 20:12 Europe/Athens: "Προχώρησε δίχως περικοπές μέχρι το τέλος και αυξάνοντας το token budget σε κάθε περίπτωση που απαιτείται." (ruling 2026-12-14T18:12:24.692Z). This supersedes the proportionality cut, the iCal deferral and the wave-by-wave budget rulings. One item is deferred by a ruling still in force: the backup restore drill (ruling 2026-12-14T18:08:23.947Z). The move of the matter page's business-date hook to `GET /business-date` (AC-UX-7 and AC-NEWM-12), deferred on 15 Dec 2026 with an approval pending, is back in v1: the user approved the edit of the frozen test on 15 Dec 2026, 17:46 Europe/Athens, and it is built in wave 4 (§12.4; §14, amendments of 16 Dec 2026).
- **Out of v1:** mobile app, multi-tenancy, sign-up, billing, issuing invoices or myDATA, AI, recording, court diary, KYC, client portal, dark theme, Dropbox API sync, mailbox integration, malware scanning of uploads, Greek public holidays in date proposals, English catalogue.
- **Security baseline even in the demo:** cookie sessions (12 hours idle, 7 days absolute), Argon2id, rate-limited auth with six allowed auth paths, default-deny API, audit log of reads and writes on client and matter data, per-client export and deletion, a hashed and revocable calendar-feed token, TLS at the edge, secrets only from environment variables, no third-party requests of any kind.
- **Build size:** 50 task cards in 5 waves (wave 0 scaffold: 5; wave 1: 9; wave 2: 9; wave 3: 19; wave 4: 8). Sizes: 8 L, 38 M, 4 S. 26 cards are high risk. Wave 4 (T-43 to T-50) was added at the spec touch of 16 Dec 2026 after wave 3 (§12.4, §14): the Idempotency-Key and the business-date hook, which the user decided on 15 Dec 2026, the `create-admin` command, and the corrections that the rulings of wave 3 left open. Up to 3 builders in parallel. Wave 3 grew from 9 to 19 cards at the spec touch of 15 Dec 2026 before wave 3 (§12.4, §14): 5 cards of new work (T-33 to T-36, T-41) and 5 from making T-25, T-27, T-28 and T-29 smaller (T-37 to T-40, T-42). Two of the wave 2 cards, T-31 and T-32, were added on 15 Dec 2026 for the amendment of §4.11 and are built first in that wave.
- **Token budget:** 58.0 M effective tokens by the card values (8.9 M, 10.3 M, 12.9 M, 18.5 M and 7.4 M per wave; wave 4 is new and takes the total above the 56 M that `phases.build` holds since 15 Dec 2026, so it needs one more raise under the user's standing words; wave 2 grew by 2.0 M with T-31 and T-32, wave 3 by 8.2 M at the spec touch before wave 3, of which 6.3 M is new work and 1.9 M the price of smaller cards, and `.forge/budget.json` is the orchestrator's to raise), against a 15 M fallback. All waves are built in sequence with no budget stop; the orchestrator raises the phase budget citing the user's words (ruling 2026-12-14T18:12:24.692Z).
- **After wave 1:** the built screens are shown to the user (design direction check). It informs him and no longer blocks wave 2 (ruling 2026-12-14T18:12:24.692Z). The commercial and IP conversation with Maria is due before wave 2 starts (ruling 2026-12-14T18:08:23.996Z).
- **Acceptance criteria:** 309 in v1 (40 in wave 0, 75 in wave 1, 92 in wave 2, 75 in wave 3, 27 in wave 4) plus 1 deferred (AC-OPS-2). 91 of the v1 criteria come from NFRs and limits (§12.3, whose table also names the deferred one). Of the 27 wave 4 criteria 25 are new (one of them, AC-NEWM-13, from the panel fold of 16 Dec 2026) and 2, AC-UX-7 and AC-NEWM-12, return from the deferred list with their ids and text. 19 of the wave 2 criteria are the amendment of 15 Dec 2026; 21 of the wave 3 criteria were added at the spec touch before wave 3 (23 were written there, 2 of them the deferred pair), no row of waves 0 to 2 was renumbered, and one, AC-UX-5, was reworded in one place (§14, amendment 9).
- **Top risks:** (1) template content is legal advice in product form and no lawyer has reviewed it; (2) the user has not seen the design and the build no longer waits for him, so a late objection reworks UI of two waves instead of one; (3) about 40 M tokens are spent on an unpaid build with no agreement on IP or running cost; (4) someone enters real client data into the demo.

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
| `api` (apps/api) | Fastify with the zod type provider. Auth, business rules, audit, uploads, mail, jobs. | Modules under `src/modules/<domain>/{routes,service,repo}.ts`, registered with `@fastify/autoload`. Services are framework-free. A module may hold further framework-free files beside these three, as built in waves 1 and 2: `writes.ts` and `reads.ts` (the two halves of a service that grew), `rules.ts` (pure rules and the module's problem helpers) and small helpers such as `hooks.ts` or `cursor.ts`. The loader still registers exactly one `routes.ts` per module directory (ADR-23). |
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
| `audit.retention` | daily 03:10 Europe/Athens | deletes audit rows whose `at` is older than the database's `now()` minus `AUDIT_RETENTION_MONTHS` (24) |
| `auth.cleanup` | daily 03:20 | deletes expired sessions, sessions older than 7 days and expired verification tokens |
| `idempotency.cleanup` (wave 4) | hourly, at minute 40 | deletes rows of `idempotency_keys` whose `created_at` is older than the database's `now()` minus 24 hours (§4.2) |

Job handlers are plain functions tested directly; tests do not start pg-boss.

### 2.4 Observability, backup, rollback
- Logs: pino JSON to stdout. `redact` covers `req.headers.authorization`, `req.headers.cookie`, `res.headers["set-cookie"]`, `*.password`, `*.token`, `*.newPassword`, `*.currentPassword`, and query strings on `/auth/*`. Request logs carry method, route pattern, status, duration, request id and person id. They never carry request bodies, client names, matter titles, note text or search terms.
- No error tracker and no analytics (fixed decision 5). Errors are in the logs with a request id that the UI shows to the user.
- `GET /health` → `{"status":"ok","db":"ok","storage":"ok"|"off","version":"x.y.z"}`; 503 with `"status":"degraded"` when the database or a configured storage is unreachable.
- Backup, restore and rollback use the scaffold scripts (`deploy/backup.sh`, `restore.sh`, `restore-drill.sh`, `deploy.sh`). With profile `storage` on, the backup includes the Garage volumes. The restore drill with its RPO and RTO targets is deferred (ruling 2026-12-14T18:08:23.947Z) and is required before real client data; losing the demo database means seeding again.

### 2.5 Clock
There are two clocks, and each rule uses exactly one.
- **Business clock:** one `Clock` (`apps/api/src/lib/clock.ts`) gives the civil date in `Europe/Athens` for Σήμερα, the seed, matter codes, calendar and finance months. `FIXED_NOW` (ISO instant) pins it for tests and e2e; the API refuses to boot with `FIXED_NOW` set when `NODE_ENV=production`.
- **Real clock:** session and token lifetimes (Better Auth and the session resolver) use the system time, and audit retention (trigger and job) uses the database's `now()`, as do the 24 hours for which an answer is kept under its Idempotency-Key (§4.2). `FIXED_NOW` never affects them, so a test that pins the business clock cannot make a retention or expiry test fail as real time passes.
- **Row timestamps:** `done_at` and `updated_at` of a step are written with the database's `now()`, not with the business clock (ruling 2026-12-14T23:52:13.434Z). They are instants for display and audit and are never compared with a business date.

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
| `chains` | `matter_id` (cascade), `name`, `template_id` (null), `version` (int, optimistic lock; what raises it: §4.4), `created_at` | idx `(matter_id)`; unique `(id, matter_id)` (migration `0001`, wave 3) | none |
| `actions` | `matter_id` (cascade), `chain_id` (null, cascade), `position` (null for standalone), `title`, `how_note`, `owner_person_id`, `due_on` (null), `is_deadline`, `due_source` (`template` or `manual`), `anchor_label` (null), `offset_value`, `offset_unit` (snapshot for recomputation), `status` (`open` or `done`), `done_at`, `done_by`, `created_by`, timestamps | idx `(practice_id, status, due_on)`, `(practice_id, owner_person_id, status, due_on)`, `(matter_id, chain_id, position)`; fk `(chain_id, matter_id)` to `chains(id, matter_id)` on delete cascade, so a step can only belong to a chain of its own matter (migration `0001`, wave 3) | P |
| `events` | `matter_id` (cascade), `occurred_on`, `start_time`, `end_time` (both null or both set), `minutes` (0 to 1440), `kind` (enum, §3.1), `note` (≤ 10 000), `author_person_id`, `billable`, `rate_cents`, `source` (`composer` or `quick`), `source_action_id` (null, set null), `created_by`, timestamps | idx `(matter_id, occurred_on desc, start_time desc)`, `(practice_id, occurred_on)`; unique `(source_action_id, author_person_id, occurred_on)` where `source = 'quick'` | P |
| `event_links` | `event_id` (cascade), `url` (≤ 2 048), `label`, `kind` (`dropbox`, `email`, `other`), `position` (int ≥ 0, default 0: the order of the links of one entry; migration `0001`, wave 3) | idx `(event_id)` | P |
| `attachments` | `event_id` (cascade), `matter_id`, `client_id`, `file_name` (≤ 255), `mime_type` (sniffed), `size_bytes`, `sha256`, `storage_key` (unique), `uploaded_by`, `created_at` | idx `(event_id)`, `(practice_id)` | P |
| `invoices` | `client_id` (restrict), `external_number` (≤ 40), `issued_on`, `net_cents` (> 0), `vat_rate_bp` (default 2400), `gross_cents`, `note`, `created_by`, `created_at` | unique `(practice_id, external_number)`; idx `(practice_id, client_id)` | F |
| `payments` | `invoice_id` (cascade), `received_on`, `amount_cents` (> 0), `created_by`, `created_at` | idx `(practice_id, received_on)` | F |
| `calendar_feeds` | `person_id` (unique; one feed per person), `token_hash` (SHA-256 hex, unique; the token itself is never stored), `created_at`, `last_used_at` | unique `(person_id)`, unique `(token_hash)` | A (credential) |
| `idempotency_keys` (migration `0002`, wave 4) | `person_id` (fk `people`), `route_key` (`actionQuickTime` or `eventCreate`), `key` (16 to 64 characters), `request_hash` (SHA-256 hex of the request, §4.2), `response_status` (200 or 201), `response_body` jsonb (the answer as it was sent) and `event_id` (fk `events` on delete cascade: the entry that the request wrote), **these three nullable in the table and always set before COMMIT** (§4.2), `created_at` | unique `(practice_id, person_id, route_key, key)`; idx `(created_at)`; deferred constraint trigger `idempotency_keys_complete`: a COMMIT that would leave one of the three answer columns null fails with SQLSTATE 23514 | P (the stored answer of an entry create holds its note; kept 24 hours, §3.2) |
| `audit_log` | `at`, `actor_person_id` (null = system), `action`, `entity_type`, `entity_id`, `client_id`, `matter_id`, `ip`, `request_id`, `meta` jsonb. **No foreign keys.** | idx `(practice_id, at desc)`, `(practice_id, client_id, at desc)`, `(practice_id, actor_person_id, at desc)`; triggers in §7 | I (actor, ip) |

**Migrations.** `0000_init` is the whole schema of wave 0 (ADR-4) and is never edited. Wave 3 adds exactly one follow-up migration, `0001`, owned by T-34 (ADR-26): `event_links.position`, filled for existing rows per entry in the order of their ids (the order the code of wave 2 read them in); the unique `(id, matter_id)` on `chains`; and the composite foreign key of `actions`. It is forward-only, must run on a database that holds the data of wave 2, and must leave the code of wave 2 working (a deploy rollback restores images, not schemas). Links are read `order by position, id`. AC-DATA-3 and AC-LINK-3 prove it. **It fails safely:** the migrator applies the file in one transaction, so a failure leaves the schema of `0000` and all data as they were, and `deploy.sh` stops and keeps the previous images. Before it adds the foreign key the migration runs a pre-check, `select a.id, a.matter_id, c.matter_id as chain_matter_id from actions a join chains c on c.id = a.chain_id where a.matter_id <> c.matter_id`, and stops with a message that gives the number of such steps if it finds one; it repairs nothing itself. The operator then decides for each step, either setting its `matter_id` to the matter of its chain or detaching it (`chain_id` and `position` to null, which makes it a standalone step), and runs the migration again. The handlers of waves 1 and 2 are written not to produce such a row; the pre-check exists because only they stood in the way. **Wave 4 adds `0002`, owned by T-44 (ADR-37):** it creates the table `idempotency_keys` with its constraint trigger and nothing else. No table, column or constraint that existed before changes, so the code of wave 3 runs unchanged on the migrated schema and a rollback of the images needs no change of the schema. AC-DATA-4 proves it.

### 3.1 Enumerations (stable keys in `packages/shared`, Greek labels in the catalogue)
- Event kinds: `note` Σημείωση · `call` Τηλεφωνική επικοινωνία · `meeting` Συνάντηση · `office_visit` Επίσκεψη σε υπηρεσία · `drafting` Σύνταξη εγγράφου · `opinion` Γνωμοδότηση · `service` Επίδοση · `document_received` Παραλαβή εγγράφου · `filing` Κατάθεση. Not editable in v1.
- Client types: `natural` Φυσικό πρόσωπο · `natural_joint` Φυσικά πρόσωπα · `legal` Νομικό πρόσωπο · `foreign_legal` Αλλοδαπό νομικό πρόσωπο.
- Invoice status is derived, never stored: `unpaid` Ανεξόφλητο (paid = 0) · `partial` Μερική είσπραξη (0 < paid < gross) · `paid` Εξοφλήθηκε (paid = gross).

### 3.2 Retention
| Data | Retention |
|---|---|
| Client, matter, event, step, file, invoice | until an admin deletes the client (§11.2). No automatic expiry in v1. |
| Audit log | 24 months, then deleted by `audit.retention` |
| Sessions | 12 hours idle and 7 days absolute, whichever comes first; expired rows deleted daily |
| Password reset token | 60 minutes, single use |
| Invitation token | 7 days, single use |
| Calendar-feed token | until its owner revokes or regenerates it, or the user is deactivated or removed |
| Answers stored under an Idempotency-Key (`idempotency_keys`) | 24 hours on the database clock; removed at once with the entry, the matter or the client they belong to (foreign key) |
| Rate-limit counters | in memory, at most 60 minutes |

## 4. Behaviour rules
These are the rules a builder must not guess. Pure functions live in `packages/shared/src/domain/` and are used by both web and API.

### 4.1 Σήμερα
- "Today" is the Athens civil date from the clock. Only steps with status `open`, a due date and an **active** matter appear.
- Εκπρόθεσμα: `due_on < today`, oldest first. Σήμερα: `due_on = today`. Επόμενες 4 ημέρες: `today < due_on ≤ today + 4`, by date.
- Scope `office` (default) or `me`. Grouping by owner (default; the signed-in user first, then by name), by matter, or flat. Grouping is done in the browser on one response.
- "Καταγράφηκαν σήμερα" lists events with `occurred_on = today` (scope-filtered), ordered by creation time, newest first, with my minutes and the office's minutes.
- Each row has a checkbox that completes the step; the toast offers "Αναίρεση" (reopen). The "Επόμενες 4 ημέρες" section is always a flat list.
- Completing a step that is already done, or reopening a step that is already open, answers 200 with the step unchanged and writes no audit row (ruling 2026-12-14T23:52:13.434Z).
- A step that belongs to a chain reads "βήμα N από M" (§4.11).

### 4.2 One-click time (+15′, +30′)
`POST /actions/:actionId/quick-time` with 15 or 30. There is **one quick event per step, author and business day** (the Athens date of the business clock, §2.5): the first click creates an event (`source = quick`, kind `note`, note = the step title, billable, author = caller, today); later clicks the same business day add minutes to that one entry. The row shows "καταγράφηκαν N′ σήμερα". A from–to range is entered through the composer.
- Quick time on a step that is already done answers 409 `action.done` and writes nothing.
- A click that would take the quick entry above 1 440 minutes answers 409 `time.day-limit` and adds nothing (AC-TIME-6). Both rules: ruling 2026-12-14T23:52:13.434Z.
- **A repeated request is answered once** (wave 4, ADR-33; the user's decision of 15 Dec 2026, ruling 2026-12-15T15:46:15.571Z). `POST /actions/:actionId/quick-time` and `POST /matters/:matterId/events` accept the request header `Idempotency-Key`. The same rules hold for both routes:
  - **Key.** 16 to 64 characters of `A–Z a–z 0–9 - _` (a UUID fits), made by the client, one per intended write. A header that is present and does not match, or that is sent twice, answers 400 `idempotency.key-invalid` and writes nothing. A request without the header behaves as in waves 1 to 3: it is a new write every time. Every other route ignores the header like any unknown header: it is not validated there and nothing is stored.
  - **Scope.** A key belongs to the signed-in person and to the route (`practice_id`, `person_id`, route key). The same text from another person, or from the same person on the other route, is another key.
  - **First request: claim, write, fill, in one transaction.** The request first claims its key: `insert … on conflict do nothing` of a row with the key and the SHA-256 of the request (route key, path parameters and the validated body, serialised with sorted keys), before it takes any other lock. The entry does not exist yet, so the three answer columns of the row (`response_status`, `response_body`, `event_id`) are null at that point. Then the write and its audit rows run, and the same transaction fills the three columns before COMMIT. All of it commits or none of it. **A row with a null answer cannot exist after a commit:** claim and fill are one transaction, and a deferred constraint trigger on the table fails every COMMIT that would leave one of the three null (§3; AC-DATA-4). Only a 2xx answer is stored. A request that is refused or fails stores nothing, so the same key may be sent again.
  - **Replay.** The same key with the same request, within 24 hours of the first answer, gets the stored status and body and writes nothing: no entry, no minutes, no step, no audit row. The body is the one first sent, also if the entry was edited or minutes were added since. It is sent as stored and is not validated again, so a deploy inside those 24 hours cannot turn a replay into an error or into a second write.
  - **Conflict.** The same key with a different request (another step or matter, another body) answers 409 `idempotency.key-reused` and writes nothing.
  - **Two at once.** The claim of a second request with the same key waits on the unique index until the transaction of the first has ended. If that one committed, the second inserts nothing, reads the row, which is complete by then, and is answered as a replay (or with 409 for another request). If it rolled back, the insert of the second succeeds and it runs as the first. No deadlock is possible: the claim is the first lock a request takes, so a request that waits for a key holds nothing that another request needs, and after the claim the locks follow the order of every write (matter, chain, step; §4.4).
  - **Retention.** 24 hours (`IDEMPOTENCY_TTL_HOURS`) on the database clock (§2.5). An older row counts as absent, and exactly one request may take it over, with one conditional statement: `update … set` the new hash, `created_at = now()` and the three answer columns to null `where` the row's id matches `and created_at < now() - interval '24 hours' returning id`. One row returned: this request holds the key and runs as new, filling the answer before COMMIT as above. No row returned: another request took the key over a moment earlier (the update waited for it, and the condition no longer holds), so the row is read again and answered as a replay or a conflict. Two repeats of an expired key therefore write once (AC-IDEM-5). `idempotency.cleanup` deletes old rows every hour (§2.3). A row also goes with its entry: deleting the entry, its matter or its client removes the stored answer through the foreign key, after which the key is unknown again.
- **What the web sends** (wave 4). Every press of +15′ or +30′, on Σήμερα and on the calendar agenda, is one intended write with a new key (`newIdempotencyKey`). The key is kept with the failure that the row shows (`features/today/failures.ts`), and "Δοκιμή ξανά" sends the same key with the same minutes, so a click whose answer was lost is counted once. A later press is a new click with a new key. **Nothing is repeated automatically:** the rule of wave 1 stands, and the retry is the user's press.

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
- The server computes the steps itself when a matter is opened; it never uses steps from the client. `OpenMatterRequest` stays a strict schema with **one declared exception**: a `steps` field in the request body is accepted and ignored, and the answer is 201 (AC-NEWM-5). This resolves the conflict recorded in ruling 2026-12-14T19:45:37.713Z in favour of the acceptance row. Every other unknown field, `rateCents` included, is still refused with 400 (AC-CONTRACT-3).
- **Reordering** (`moveStep`): moving a step exchanges its position with its neighbour. If both steps are ordinary, they also exchange due dates, so dates stay in sequence. **If either step is marked Προθεσμία, both keep their own dates.** A deadline date changes only by an explicit edit of the date field.
- Step editing is a draft in the browser. "Τέλος επεξεργασίας" sends the whole list of open steps in one `PUT`; the removal undo exists only until then. The request carries the chain `version`; a stale version is rejected with 409 and nothing is written.
- **What raises the chain version** (as built and reviewed in waves 1 and 2; recorded here at the spec touch before wave 3). Every change to a step of a chain raises `chains.version` by one, inside the transaction that makes the change: the chain replace (`PUT …/steps`, also with an unchanged list, which still writes one `replace_steps` audit row; ruling 2026-12-15T06:44:53.807Z); completing or reopening a step, from Σήμερα, the matter page or the composer's "mark this step done"; an edit of a single chain step (`PATCH /actions/:actionId`); and a change of named dates (`PUT …/anchor-dates`) that moves at least one step of the chain. A repeated complete or reopen that changes nothing (§4.1) and a named-date change that moves no step of the chain leave the version alone. A draft opened before any of these is therefore stale, and its `PUT` answers 409 `chain.stale`. Every such write locks the matter row, then the chain row, then the step rows, never the reverse.
- **A stale draft is merged, not thrown away** (built and reviewed in wave 2: `apps/web/src/features/matter/steps/stale.ts` and `StalePanel`). After the 409 the editor shows "Τα βήματα άλλαξαν από άλλον χρήστη" and loads the live steps (AC-STEP-9), and keeps the user's draft beside them. The default action puts the user's own edits onto the live steps (`rebaseOnLive`): every live step stays, unless the user removed it and nobody changed it since; a step a colleague removed or completed is dropped from the user's list and named in the panel, never sent and never created again; the live order is kept unless only the user reordered; a field takes the user's value only where the user changed it and the colleague did not. Saving the user's list as it is remains possible, behind a confirmation dialog that names every step it would delete, every value it would overwrite and every change of order (`diffStale`); nothing is sent until the user confirms. The third choice drops the user's edits and shows the live steps. These rules have no acceptance row of their own: they exist and were reviewed, so a tests-first test could not fail first. They are held by the builder tests in that directory: `staleMerge.test.ts` (the property test "the merge over seeded scenarios › holds its invariants for 500 seeds"), `stale.test.ts` and `StaleEditor.test.ts`. Changing them is a change request.
- Seeded templates are stored with `reviewed_at = null`. An unreviewed template shows "Το πρότυπο δεν έχει ελεγχθεί ακόμη από δικηγόρο του γραφείου." in the new-matter preview and in Ευρετήριο. An admin marks a template reviewed in Ευρετήριο; any later edit of its steps clears the mark (open design issue 1; the review itself is a human task, §11.4).

### 4.5 Matter codes
`Φ-<year>/<seq>`, `seq` zero-padded to 3 digits, per practice and year, allocated from `matter_counters` under a row lock in the same transaction as the insert. The year is the Athens year of the opening date. `GET /matters/next-code` is a preview and reserves nothing.

### 4.6 Logging an entry (open design issue 4)
**One way to pick a matter:** the combobox on Σήμερα (S-WEB-4). The header button "Νέα εγγραφή" navigates to `/today?log=1`, which opens that picker with focus in it. The separate "Σε ποιον φάκελο;" page (S-WEB-9) is not built. On a matter page the inline composer needs no picker.
- The picker reads the active matters from `GET /register` and filters in the browser with `normalizeGreek` over code, title and client name. Whenever the list is shown or filtered, its **first option is the active option automatically** (`aria-activedescendant` points to it), so Enter alone picks the first match and one ArrowDown moves to the second. Order: matters whose next step is overdue or due today first (earliest due date, then matter code), then the other active matters by code.
- The composer creates the event, its links, an optional next step and an optional "mark this step done" in one transaction.
- The composer has an author field (default: me; options: active users and the matter's external associates) and a "Προθεσμία" checkbox on the next step. Both are additions to the prototype (§13).
- Files are uploaded after the event is saved, one request per file. A failed upload leaves the entry in place with "Το αρχείο δεν ανέβηκε" and a retry.
- **An entry is created once** (wave 4, §4.2). The composer sends `Idempotency-Key` with `POST /matters/:matterId/events`. One key belongs to one draft and one request body: it is made at the first press of "Καταχώριση στο χρονολόγιο", sent again with every later send of that draft while the body is equal, replaced by a new key as soon as the body differs, and dropped once the save is confirmed or the draft is discarded. It lives in memory with the draft, never in browser storage. The check for a saved copy after an unknown outcome stays as built in wave 2 (`features/composer/outcome.ts`); "Δεν υπάρχει — καταχώριση" then sends the same key, so an entry that the server did store is answered from the stored answer and is not written a second time. Uploads, edits and deletions carry no key.
- An event can be edited or deleted by the user who created it or by an admin.
- **Editing an entry: links and single files** (wave 3, T-36). Besides note, date, times, kind and billable flag, the edit form changes the entry's links (add, remove, replace; saved with the same `PATCH` as the ordered `links` list, which the API stores by `position`, AC-TL-13, AC-LINK-3; an edit that leaves the links alone sends no `links` key) and removes single files (one `DELETE /attachments/:attachmentId` per file, after a confirmation that names the file, AC-FILE-11). Both routes and `UpdateEventRequest.links` exist since waves 0 and 2; only the screen is new. Who may do it is the rule above.
- **Person pickers list full names** (ADR-32). The owner select of the composer's next step shows each person's full name, as the step editor does; initials alone are never the whole text of an option (AC-A11Y-5).
- An archived matter is read-only: new events, steps and uploads are rejected with 409 until it is reopened. A matter with open steps cannot be archived (409).
- The client card has no "Νέα εγγραφή" button (it led to the dropped S-WEB-9 page); logging starts from the matter or from Σήμερα.

### 4.7 Lookup (open design issue 5)
- **⌘K or Ctrl+K opens the lookup from anywhere**, including inside a field. It is matched on `event.code === "KeyK"`, so it works on the Greek layout (where the key yields "κ").
- **`/` opens the lookup when focus is not in a text field**; it is matched on `event.key === "/"`. Inside a field it types a slash.
- The header button "Πελάτης ή φάκελος" opens the same palette.
- Search covers clients (name, short name) and matters (code, title, client, category). It is accent-, case- and final-sigma-insensitive (`normalizeGreek`). It does not search timeline text.
- Results: at most 5 clients (names that start with the query first, then by name) and 6 matters (active before archived, then newest opening date). With an empty query: the 4 clients with the most recent events (by event date, then start time, then creation time, newest first) and up to 4 matters that have steps overdue or due today (earliest due date, then matter code).
- **Client rows carry the client's next step** (wave 3; the prototype's palette shows it): the earliest dated open step among the client's active matters, by due date and then matter code, shown as "Επόμενο: ‹title› · ‹due›". The due date is worded exactly as on the palette's matter rows, by the same `DueText` component against the `businessDate` of the answer: "εκπρόθεσμο από 11/12" with the short date for an overdue step, "σήμερα", "αύριο", and otherwise the date in full ("22/12/2026"). The long form of the client card, "εκπρόθεσμο από 11/12/2026", is not used in the palette. A client without a dated open step shows no such line (`LookupClient.nextStep`, §5.4; AC-LOOKUP-10, AC-LOOKUP-11). The limits of 5 clients and 6 matters and the one audit row per request are unchanged.
- **Possible duplicates** (Νέος πελάτης): checked from 4 typed characters. A client matches when its normalised name or short name contains the query, or when a query word of at least 4 characters is the start of a word in its name. At most 3 are shown. The hint never blocks saving.
- **Φάκελοι** lists active matters only. In the by-client view, clients that have no active matter are listed in a closing line "Πελάτες χωρίς ενεργό φάκελο", so every client is reachable from the register.

### 4.8 Small screens (open design issue 6)
Below 820 px the five navigation items collapse into a "Μενού" disclosure button (with account and sign-out). No page scrolls horizontally at 390 px. Σήμερα stacks the logged-today panel below the list with a jump link at the top.

### 4.9 Dark theme (open design issue 7)
Not built. `packages/ui-tokens` emits the light palette only and the app sets `color-scheme: light`.

### 4.10 iCal feed (DEFINE integrations; in v1 by ruling 2026-12-14T18:12:24.692Z)
- Every user can create one secret feed URL, `PUBLIC_API_URL/ical/<token>/nomodesk.ics`, on the Ημερολόγιο page (panel "Συνδρομή iCal"). Mac Calendar subscribes to it; a `webcal://` link is offered next to the copy button.
- **The token is a credential.** 32 random bytes, base64url. It is shown once, when created; only its SHA-256 hash is stored. "Νέος σύνδεσμος" replaces it (the old URL answers 404 at once); "Κατάργηση" deletes it. A deactivated or removed user's feed answers 404. An unknown, revoked or malformed token answers the same 404: the `:token` route parameter is typed as a plain string with no length or pattern rule, so a malformed value reaches the hash lookup and is not rejected earlier with a 400.
- **Content:** the owner's open steps that have a due date, plus every open step marked Προθεσμία in the practice, on active matters, due between 30 days ago and 365 days ahead. One all-day `VEVENT` per step: `UID` `<step id>@nomodesk`, `DTSTART;VALUE=DATE`, `SUMMARY` "‹Προθεσμία · ›‹step title› — ‹matter code›", `DESCRIPTION` with the owner's name and `URL` of the matter page. **Never** a client name, a timeline note, a "Πώς" note, a counterparty or a file name. RFC 5545 escaping and folding at 75 octets; `Content-Type: text/calendar; charset=utf-8`; `Cache-Control: private, max-age=300`.
- **Limits:** 60 fetches per hour per token, so that two subscribed devices polling every 5 minutes stay well inside it; 30 requests per hour per IP with unknown tokens (both answer 429).
- **Audit:** creation, regeneration, revocation and every successful fetch write an audit row for the feed's owner. The token never appears in the audit log or in application logs (request logs carry the route pattern, not the URL), and Caddy's access log is configured not to write the token segment.
- **Only the canonical path is served** (wave 4, ADR-35). The feed answers a request whose path, as the client sent it, is exactly `/ical/<token>/nomodesk.ics`: the literal segments `ical` and `nomodesk.ics`, single slashes, and a token segment without a `%`. Every other spelling that the router would decode to the same route (`/%69cal/…`, a percent-encoded character in the token or in `nomodesk.ics`) is answered like an unknown token: the same 404, no `feed_read` row, `last_used_at` untouched, counted against the unknown-token budget of the IP. Reason: Caddy's log filter redacts the token of the canonical spelling only, and a spelling it does not recognise would be written to the edge log with the token in it at every poll (ruling 2026-12-15T23:11:13.277Z). With this rule every spelling that is served is one that the filter redacts. The production smoke run checks both halves (AC-ICAL-9). A holder who sends the token in a spelling that is not served writes it to the edge log once and gets nothing for it; if the operator finds one, the answer is a new link.
- **Residual exposure, stated in the panel:** whoever holds the URL reads those titles without a password, and step titles are free text. If the calendar is added to iCloud instead of "Στο Mac μου", Apple's servers fetch the feed. With real data this needs a decision (§11.4).

### 4.11 Order of Φάκελοι and the client card, step wording, shell and ready screen (amendment of 15 Dec 2026, wave 2)
Approved by the user on 15 Dec 2026 after the design direction check (ruling 2026-12-15T04:34:37.631Z). Built by T-31 (API and contract) and T-32 (web) at the start of wave 2; the contract fields are in §5.3.
- **Terms.** The business date is the `businessDate` of the response (the Athens civil date of the business clock, §2.5). A matter's next step is its earliest open step with a due date, as before. A matter is **overdue** when that step is due before the business date (rank 0), **due today** when it is due on the business date (rank 1), and **quiet** otherwise, including a matter with no dated open step (rank 2).
- **Name order** (`compareNamesGreekFirst` in `packages/shared/src/domain/text.ts`). Two names are compared on `normalizeGreek(name)`: first by the script of the first character (a Greek letter before a Latin letter, anything else last), then by code point of the normalised text (which is alphabetical inside each script, without regard to case, accents or final sigma), then by code point of the name as written. A caller breaks a remaining tie by id. The order is computed in the API service, so it does not depend on the database collation. It applies to the client groups of Φάκελοι, to the closing line "Πελάτες χωρίς ενεργό φάκελο" and to `GET /clients`.
- **Φάκελοι by client.** A client group takes the lowest rank among the lines it shows (after the category filter). Groups are ordered by rank; among overdue groups by the earliest overdue due date of their shown lines, oldest first; then by name order; then by client id. So: clients with overdue work, then clients with work due today, then everyone else by name with Greek names before Latin ones.
- **Lines inside a group** (both groupings): by rank; among overdue lines by due date, oldest first; then by matter code (year, then sequence), which was the only rule before.
- **Φάκελοι by category.** The groups stay in the order of the index (the practice's category order, an archived category that still holds active matters last). Urgency never moves a category; it orders the lines inside each category by the rule above.
- **Category filter.** The filter is applied first, then the order. The category index, `totalActive` and `dueCounts` are always unfiltered.
- **Client card.** Active matters by rank; among overdue matters by due date, oldest first; then by the order used before (newest opening date first, then code descending). Archived matters are unchanged (newest closing date first). **AC-CLIENT-1 and AC-CLIENT-6 read together:** a folder card names two different people, and both rows hold. The owner of its next step stands at the end of the next-step line (`nextStep.ownerName`; AC-CLIENT-1, "its next step with owner and date"); the lead of the matter stands on a line of its own (`leadName`; AC-CLIENT-6). AC-CLIENT-1 was written while the card took the date from `GET /today`; since T-32 the card words due dates against its own `businessDate` and asks neither `/today` nor `/people` (AC-CLIENT-6), and everything AC-CLIENT-1 observes is unchanged, including "εκπρόθεσμο από 11/12/2026" with the full date.
- **The web renders the order the API gives** and never sorts these lists again. The matter picker of §4.6 keeps its own order.
- **Step wording.** A step that belongs to a chain reads "βήμα N από M": N is its position and M the **chain length**, defined as the greater of the number of steps in the chain (done and open together) and the highest position in it. The two are equal for every chain the app creates or edits; they differ only for seeded chains whose earlier or later steps were not seeded (Φ-2026/057 holds steps 3 and 4 only and reads "βήμα 3 από 4"), so N never exceeds M. The seed is not extended to complete those chains (decision of 15 Dec 2026 by the orchestrator under the user's standing delegation, reported to the user; §16): a partial seeded chain reads by this rule. On Σήμερα it is part of the row's second line ("βήμα 4 από 6 · σήμερα"). On the client card it follows the next step of a folder card in brackets ("(βήμα 4 από 6)"). On the matter page the visible marker stays the number in the circle, as designed, and "βήμα 4 από 6" is the marker's accessible text; there M is computed by the same rule from `chain.steps`, so the matter page needs no new field. A standalone step carries no such text. **Only Σήμερα, the client card and the matter page show the wording.** The lines of Φάκελοι and the lookup palette do not show "βήμα N από M", although `chainPosition` and `chainLength` travel in their answers with `StepSummary`.
- **Positions after a step edit.** `PUT …/steps` never renumbers a chain from 1 and never moves a done step. The open steps of the list take, in the order sent, the positions that the chain's open steps held before the edit, lowest first; a list longer than that continues after the highest position in the chain. So a moved step exchanges positions with its neighbour (§4.4), a step added at the end takes the next position after the highest, an app-made chain stays numbered without gaps (AC-STEP-6, AC-STEP-9), and the seeded chain of Φ-2026/057 still starts at 3 after an edit. The chain length after an edit follows the same rule as above: the greater of the step count and the highest position.
- **Lines of Φάκελοι.** "Τελευταίο ‹date› · ‹kind› · ‹author initials›" and "Επόμενο ‹due› · ‹title› · ‹owner initials›", as in the prototype. Initials on these lines are plain text after " · " (an `abbr` whose `title` is the full name), not a boxed chip. Σήμερα keeps its chips.
- **Shell header.** The practice name from `GET /me` is shown in small type next to the Nomodesk mark, inside the same link to `/today`. While `/me` is pending the mark stands alone. No request is added. The name is cut with an ellipsis and never wraps the header. From wave 3 the element that shows it carries the full name as its `title`, and the accessible name of the link always holds the full name (AC-NAV-5).
- **Ready screen** (S-WEB-2). Panel 1: the count of legal categories, then the first 7 category names as "§ ‹name›" and "και N ακόμη" when there are more. Panel 2: the count of templates, then the first 6 template names and "και N ακόμη" when there are more. Panel 3: "18 φάκελοι σε 11 πελάτες", then "13 ενεργοί" and "5 αρχειοθετημένοι". The prototype's three further lines of panel 3 (timeline entries, open steps, users and offices) are not part of the approval and are not built (§16).
- **Business date on screens.** Φάκελοι and the client card take the date from their own response and make no request to `GET /today`; the register's kicker ("6 βήματα σήμερα, 2 εκπρόθεσμα") comes from `dueCounts`. The matter page response carries no date. The matter page, and with it the preview of Νέος φάκελος, read the date from `GET /business-date` from wave 4 (ADR-27; T-49; AC-UX-7, AC-NEWM-12): one hook, `useBusinessDate`, on a query of its own (`apps/web/src/lib/business-date.ts`, key `["business-date"]`, `staleTime` at most 60 s), and after it no file under `features/matter` or `features/new-matter` requests `GET /today`. In waves 2 and 3 both screens read the date from `GET /today`, which wrote a false `today` view row in the access log for every matter page and every Νέος φάκελος opened (§7); wave 4 ends that. The bound is unchanged: a date still pending 3 s after the page data is shown is treated as unavailable, the steps show plain dates and the notice with "Δοκιμάστε ξανά" appears (AC-UX-5 states the bound for the business-date request, whichever route serves it; since the approved edit of wave 4 its frozen test holds that request pending on both paths, `/today` and `/business-date`, §14). The browser clock is never used for what is overdue, due today or due tomorrow, on any screen.
- **People list in the web.** One module, `apps/web/src/lib/people.ts`, owns the React Query key `["people", "list"]`, caches the raw answer of `GET /people` and lets each reader select from it. No feature defines that key itself (AC-UX-6). The client card no longer requests `GET /people`: the lead's name comes with the card (`leadName`).
- **A practice without categories** (wave 4, panel fold; T-49; AC-NEWM-13). `create-admin` leaves a practice with no categories and no templates (§6). Νέος φάκελος then shows, in place of the category index, the notice "Δεν υπάρχουν ακόμη κατηγορίες" and offers no enabled "Άνοιγμα φακέλου". An admin gets the link "Ευρετήριο › Κατηγορίες" to `/settings/categories`; anyone else gets the sentence "Ζητήστε από διαχειριστή του γραφείου να προσθέσει κατηγορίες" and no link. The first panel of the ready screen, which then counts 0 categories, carries the same link or the same sentence. Neither appears while the list is still loading or after its request failed. Which taxonomy a real office starts with is the user's open decision (§16); until he decides, `create-admin` makes none.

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
| `GET /config` | public | | `PublicConfigResponse` `{ demoMode, mailEnabled, version }` (the only source of these two flags) | `common.ts` |
| `GET /business-date` | user (not recorded in the audit log, §7; wave 3) | | `BusinessDateResponse` `{ businessDate }`, sent with `Cache-Control: no-store` | `common.ts` |
| `POST /auth/sign-in/email` | public | Better Auth (`SignInInput`) | Better Auth | `auth.ts` |
| `POST /auth/sign-out` | public | Better Auth | Better Auth | `auth.ts` |
| `POST /auth/request-password-reset` | public | Better Auth (`RequestResetInput`) | Better Auth | `auth.ts` |
| `POST /auth/reset-password` | public | Better Auth (`ResetPasswordInput`) | Better Auth | `auth.ts` |
| `POST /auth/change-password` | user (401 without a session before Better Auth is called; counted by the per-person limit; ruling 2026-12-14T23:38:11.650Z) | Better Auth (`ChangePasswordInput`) | Better Auth | `auth.ts` |
| `GET /auth/get-session` | public | Better Auth | Better Auth | `auth.ts` |
| `GET /me` | user | | `MeResponse` `{ person, practice, firstLogin }` | `auth.ts` |
| `POST /me/ready-seen` | user | | 204 | `auth.ts` |
| `GET /me/export` | user | | `MyDataExport` | `privacy.ts` |
| `GET /me/calendar-feed` | user | | `CalendarFeedStatus` `{ active, createdAt, lastUsedAt }` | `calendar.ts` |
| `POST /me/calendar-feed` | user | | `CalendarFeedCreated` `{ url, createdAt }` (201; creates or regenerates) | `calendar.ts` |
| `DELETE /me/calendar-feed` | user | | 204 | `calendar.ts` |
| `GET /practice/summary` | user | | `PracticeSummaryResponse` | `people.ts` |
| `GET /people` | user | | `PeopleListResponse` | `people.ts` |
| `GET /categories` | user | | `CategoryListResponse` (each category with its `matterCount`, wave 4, §5.5) | `taxonomy.ts` |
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
| `POST /matters/:matterId/events` | user | `CreateEventRequest`; optional header `Idempotency-Key` (wave 4, §4.2) | `EventCreatedResponse` (201) | `events.ts` |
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
| `POST /actions/:actionId/quick-time` | user | `QuickTimeRequest` `{ minutes: 15 or 30 }`; optional header `Idempotency-Key` (wave 4, §4.2) | `QuickTimeResponse` | `actions.ts` |
| `GET /lookup` | user | `LookupQuery` `{ q }` | `LookupResponse` | `search.ts` |
| `GET /calendar` | user | `CalendarQuery` `{ from, to }` | `CalendarResponse` | `calendar.ts` |
| `GET /ical/:token/nomodesk.ics` | public (the token is the credential) | `CalendarFeedParams` | `text/calendar` | `calendar.ts` |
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
| `POST /users` | admin | `InviteUserRequest` | `InviteUserResponse` `{ user, inviteSent }` (201) | `admin.ts` |
| `PATCH /users/:personId` | admin | `UpdateUserRequest` | `UserSchema`; 409 `person.removed` for a removed person made active or admin (wave 4, §6.1) | `admin.ts` |
| `POST /users/:personId/resend-invite` | admin | | 204; 502 `mail.failed` if the mail server did not take the mail (wave 4, §6) | `admin.ts` |
| `DELETE /users/:personId` | admin | | 204 (removes credentials, §11.2; guarded by the last-admin rule, §6.1) | `privacy.ts` |
| `POST /externals` | admin | `SaveExternalRequest` | `PersonSchema` (201) | `admin.ts` |
| `PATCH /externals/:personId` | admin | `SaveExternalRequest` | `PersonSchema` | `admin.ts` |
| `GET /audit` | admin | `AuditQuery` `{ clientId?, actorId?, from?, to?, cursor? }` | `AuditListResponse` | `audit.ts` |

**Route keys** (`routes.<key>` in `packages/shared/src/routes.ts`), in the order of the table above (the six `/auth/…` rows are served by Better Auth and have no key): `health`, `config`, `businessDate`, `me`, `meReadySeen`, `meExport`, `calendarFeedStatus`, `calendarFeedCreate`, `calendarFeedRevoke`, `practiceSummary`, `peopleList`, `categoriesList`, `templatesList`, `register`, `clientsList`, `clientDuplicates`, `clientCard`, `clientCreate`, `clientUpdate`, `clientExport`, `clientDelete`, `matterNextCode`, `matterOpen`, `matterPage`, `matterUpdate`, `matterArchive`, `matterReopen`, `matterAnchorDates`, `chainReplaceSteps`, `timeline`, `eventCreate`, `eventUpdate`, `eventDelete`, `attachmentUpload`, `attachmentDownload`, `attachmentDelete`, `today`, `actionCreate`, `actionUpdate`, `actionDelete`, `actionComplete`, `actionReopen`, `actionQuickTime`, `lookup`, `calendar`, `calendarFeedIcs`, `financeStatement`, `invoicesList`, `invoiceRecord`, `invoiceDelete`, `paymentRecord`, `paymentDelete`, `categoryCreate`, `categoryUpdate`, `templateCreate`, `templateSave`, `templateReview`, `templateArchive`, `usersList`, `userInvite`, `userUpdate`, `userResendInvite`, `userRemove`, `externalCreate`, `externalUpdate`, `auditList`.

The auth module routes exactly those six `/auth/…` paths to Better Auth; any other path under `/auth/` answers 404 before Better Auth is called (§6).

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
| `/calendar` (`?view=month` or `week`: from wave 4 the view is read from the address, and a change of view replaces the address without a new history entry, AC-CAL-7; panel "Συνδρομή iCal"), `/finance` | S-WEB-13 to S-WEB-15, S-WEB-23 | 3 |
| `/settings` (redirects to `/settings/categories`), `/settings/categories`, `/settings/templates`, `/settings/users`, `/settings/audit` (admins only; anyone else gets the not-found state), under one layout that carries the sub-navigation of Ευρετήριο (ADR-29). Where a wave 3 criterion says "tab", it means one of these four sections | S-WEB-16, S-WEB-19 | 3 |
| `/healthz` (route handler, no session: 200 `{"status":"ok","version":…}`) | none; liveness of the web server for `pnpm dev`, the e2e harness and the container healthcheck | 0 |
| `/account` | S-WEB-17 | 1 |
| `/legal/terms`, `/legal/privacy`, `/legal/cookies` | S-WEB-20 | 3 |

### 5.1 Rate limits (`@fastify/rate-limit`, in-process store, ADR-6)
| Scope | Limit | Key | Result |
|---|---|---|---|
| Sign-in | 5 failed attempts per 15 minutes | email + IP | 429 with `Retry-After` |
| Password reset request | 3 per hour | email + IP | 429 |
| Client export | 5 per hour | person | 429 |
| Calendar feed fetch | 60 per hour | token | 429 |
| Calendar feed, unknown token | 30 per hour | IP | 429 |
| Any authenticated request | 300 per minute | person | 429 |
| Uploads being received (`UPLOAD_LIMITS`, built in wave 2) | 4 at a time; 16 more wait in arrival order, each for at most 30 s | practice | 429 `rate-limited` with `Retry-After: 5` for an upload beyond those 20 and for one that waited 30 s |

`trustProxy` is set to the Caddy network range from `TRUST_PROXY`, never `true`.

**Upload gate** (`apps/api/src/modules/attachments/upload-gate.ts`; code constants, not environment variables; in process like the other counters, ADR-6). A slot is taken before the body is read, so at most 4 × 20 MB of upload bytes per practice are held in memory. The body of an admitted upload may go 20 s without a byte and take 300 s in all before the request is dropped; a slot is given back after 420 s whatever happens, and at once if the client goes away. These limits were built and reviewed in wave 2 and are held by builder tests (`upload-sockets.int.test.ts`, `attachments.int.test.ts`); they have no acceptance row, because a tests-first test cannot fail first on behaviour that exists (TASKS.md, "Harden / later").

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
| `Idempotency-Key` request header (wave 4) | 16 to 64 characters of `A–Z a–z 0–9 - _`; anything else answers 400 `idempotency.key-invalid` (§4.2) |
| Any free text of a request body or query (the texts of this table; ids, dates, times, enumerations, email, ΑΦΜ and passwords are judged by their own format) | no U+0000, no other control character (U+0001 to U+001F, U+007F) and no lone surrogate; tab and line breaks are accepted only in the event note, the step "Πώς" note and the invoice note. A violation answers 400 `validation.failed` naming the field with `control-character` or `encoding`, before any database call. One rule in `packages/shared` for every write from wave 3 (`textFault`, §5.4); until then only the client routes had it and a NUL elsewhere answered 500 (ruling 2026-12-15T07:17:27.726Z) |

### 5.3 Contract additions of wave 2 (amendment of 15 Dec 2026)
Additive only: no route, route key or existing field changes. Every new response field is required (never optional), so a consumer does not guess. Owner: T-31. No change to `packages/api-client` is needed beyond the types it derives.

| Export (file in `packages/shared/src/`) | Addition | Type | Meaning |
|---|---|---|---|
| `RegisterResponse` (`matters.ts`) | `businessDate` | `IsoDate` | The Athens civil date of the business clock the answer was computed for |
| `RegisterResponse` (`matters.ts`) | `dueCounts` | `{ overdue: int ≥ 0, today: int ≥ 0 }` | Open dated steps of the whole office on active matters, due before and on the business date: the counts of Σήμερα with scope `office`; never filtered by category |
| `RegisterLine` (`matters.ts`) | `lastEventKind`, `lastEventAuthorName`, `lastEventAuthorInitials` | `EventKind \| null`, `string \| null`, `string \| null` | Kind and author of the matter's latest entry, the one that gives `lastEventOn`; among entries of that date the latest by the order of §4.7 (start time, then creation time, newest first); all three null when the matter has no entry |
| `ClientCardResponse` (`clients.ts`) | `businessDate` | `IsoDate` | As on the register |
| `ClientMatterSummary` (`clients.ts`) | `leadName` | `string` | Full name of the matter's lead, also when that person is inactive |
| `StepSummary` (`common.ts`) | `chainPosition`, `chainLength` | `int ≥ 1 \| null` each | Position of the step in its chain and the chain length of §4.11 (the greater of the step count and the highest position); both null for a standalone step. Reaches the register, the client card and the lookup |
| `TodayActionSchema` (`actions.ts`) | `chainLength` | `int ≥ 1 \| null` | Chain length of §4.11; null for a standalone step (`position` is already there) |
| `PracticeSummaryResponse` (`people.ts`) | `categoryNames`, `templateNames` | `string[]` each | Names of the categories and of the templates that are not archived, in the order of `GET /categories` and `GET /templates`; their lengths equal `counts.categories` and `counts.templates` |
| `PracticeSummaryResponse` (`people.ts`) | `counts.activeMatters`, `counts.archivedMatters` | `int ≥ 0` each | Their sum equals `counts.matters` |
| `LookupResponse` (`search.ts`) | `businessDate` | `IsoDate` | As on the register; filled by T-17, so the palette never asks `GET /today` for it |
| `PROBLEM_CODES` (`problem.ts`) | `actionDone`, `timeDayLimit` | `"action.done"`, `"time.day-limit"` | The two codes of §4.2, until now string literals in the API and in the web catalogue |
| `OpenMatterRequest` (`matters.ts`) | `steps` | `z.unknown().optional()` | Accepted and ignored (§4.4); the schema stays strict for every other key |
| `compareNamesGreekFirst` (`domain/text.ts`) | new function | `(a: string, b: string) => number` | The name order of §4.11 |

### 5.4 Contract additions of wave 3 (spec touch of 15 Dec 2026 before wave 3)
Additive only; every new response field is required. Owner: T-33, the only wave 3 card that holds `packages/shared` and `packages/api-client` (ADR-31). `packages/api-client` changes only by the types it derives.

| Export (file in `packages/shared/src/`) | Addition | Type | Meaning |
|---|---|---|---|
| `routes` (`routes.ts`), `BusinessDateResponse` (`common.ts`) | route key `businessDate`: `GET /business-date`, auth `user` | `{ businessDate: IsoDate }` | The Athens civil date of the business clock (§2.5). Implemented by T-35; not recorded in the audit log (§7). The matter page and Νέος φάκελος call it from wave 4 (T-49; §4.11) |
| `LookupClient` (`search.ts`) | `nextStep` | `StepSummary \| null` | The earliest dated open step among the client's active matters (due date, then matter code); null without one. Filled by T-35 |
| `PROBLEM_CODES` (`problem.ts`) | `chainStepUnknown`, `chainStepDuplicate`, `chainStepDone`, `personUnknown`, `personNotUser`, `matterLeadRequired`, `categoryArchived`, `templateArchived`, `templateCategoryMismatch`, `eventStepOtherMatter`, `eventQuickConflict`, `uploadConflict` | `"chain.step-unknown"`, `"chain.step-duplicate"`, `"chain.step-done"`, `"person.unknown"`, `"person.not-user"`, `"matter.lead-required"`, `"category.archived"`, `"template.archived"`, `"template.category-mismatch"`, `"event.step-other-matter"`, `"event.quick-conflict"`, `"upload.conflict"` | The 12 codes that waves 1 and 2 answered from the module-local constants `STEP_PROBLEMS`, `MATTER_PROBLEMS`, `EVENT_PROBLEMS` and `UPLOAD_CONFLICT`. The values do not change; the module constants are deleted by T-34 and T-35 (AC-CONTRACT-6) |
| `dueFromAnchor` (`domain/templates.ts`) | new function | `(step: { offsetValue: number \| null; offsetUnit: "days" \| "months" \| null; isDeadline: boolean }, base: string \| null) => string \| null` | The one legal-date function (§4.4): base plus offset, months clamped to the end of the month, an ordinary step rolled from Saturday or Sunday to Monday, a deadline step never rolled. `instantiateTemplate` calls it, and it replaces `anchoredDue` of the API, so the preview in the browser and the server cannot compute two different dates (AC-DOM-15) |
| `textFault` (`domain/text.ts`) | new function, applied by every free-text field of every request body and query schema (§5.2) | `(text: string, options: { multiline: boolean }) => "control-character" \| "encoding" \| null` | The text rule of §5.2 (AC-LIM-2, AC-LIM-3) |

**Not changed:** `MatterPageResponse` carries no business date (ADR-27). `UpdateEventRequest.links` exists since wave 0 and is now used by the web (§4.6). `event_links.position` appears in no response: the order of `links` in an answer is the order.

### 5.5 Contract additions of wave 4 (spec touch of 16 Dec 2026 after wave 3)
Additive only. **No route, route key or auth level is added or changed:** the frozen permission sweep of wave 3 (AC-PERM-2, AC-PERM-4) holds its own list of routes and compares it with the route table, so a new route would turn a frozen test red (ADR-38). Owner: T-43, the only wave 4 card that holds `packages/shared`, `packages/api-client` and the catalogue file `apps/web/messages/el/errors.json`.

| Export (file in `packages/shared/src/` unless a path is given) | Addition | Type | Meaning |
|---|---|---|---|
| `IDEMPOTENCY_HEADER`, `IdempotencyKey`, `IDEMPOTENCY_TTL_HOURS`, `newIdempotencyKey` (`idempotency.ts`, a new file, exported from the package index) | new exports | `"Idempotency-Key"`; `z.string().regex(/^[A-Za-z0-9_-]{16,64}$/)`; `24`; `() => string` (a UUID from `crypto.randomUUID()`) | The header of §4.2, its format, its retention in hours, and the one way the web makes a key |
| `RouteDef` (`routes.ts`) | `idempotent` | `true` or absent | `true` on `routes.actionQuickTime` and `routes.eventCreate` and on no other route |
| `ApiClient.request` (`packages/api-client/src/client.ts`) | `idempotencyKey` in the request input, beside `params`, `query` and `body` | `string` or absent; the types accept it only for a route with `idempotent: true` | Sent as the `Idempotency-Key` header. Without the option no such header is sent; the client never makes a key itself |
| `PROBLEM_CODES` (`problem.ts`) | `idempotencyKeyInvalid`, `idempotencyKeyReused`, `personRemoved`, `mailFailed` | `"idempotency.key-invalid"` (400), `"idempotency.key-reused"` (409), `"person.removed"` (409), `"mail.failed"` (502) | §4.2, §6.1 and §6 |
| `CategorySchema` (`taxonomy.ts`) | `matterCount` | `int ≥ 0`, required | Matters of the practice in the category, active and archived together. It travels in `GET /categories`, `POST /categories` (0) and `PATCH /categories/:categoryId`. The Κατηγορίες section of the prototype reads "N φάκελοι · M πρότυπα" on every row (S-WEB-16a); wave 3 built the count of templates only (ruling 2026-12-16T01:26:57.544Z) |

**Greek texts of the four codes** (`apps/web/messages/el/errors.json`, written by T-43 in the commit that adds the codes, so that the wave 1 test "covers every problem code of the contract" never turns red): `idempotency_key_invalid` "Το αίτημα δεν ήταν έγκυρο. Ανανεώστε τη σελίδα και δοκιμάστε ξανά." · `idempotency_key_reused` "Το αίτημα στάλθηκε ήδη με άλλο περιεχόμενο. Ελέγξτε το χρονολόγιο πριν δοκιμάσετε ξανά." · `person_removed` "Ο χρήστης έχει αφαιρεθεί και δεν μπορεί να ενεργοποιηθεί ξανά ή να γίνει διαχειριστής. Προσκαλέστε τον ως νέο χρήστη." · `mail_failed` "Το email δεν στάλθηκε, γιατί ο διακομιστής αλληλογραφίας δεν το παρέλαβε. Ο προηγούμενος σύνδεσμος πρόσκλησης δεν ισχύει πια. Δοκιμάστε ξανά."

**Not changed:** `POST /users/:personId/resend-invite` still answers 204 with no body (ADR-36). `UserSchema` gains no field: the API, not the web, tells a removed person apart (§6.1). `matterCount` is filled by the card that adds it (T-43 also holds `apps/api/src/modules/taxonomy`), so no answer is without a required field between two cards. The two frozen web fixtures that parse categories (`apps/web/test/fixtures/demo-api.ts` and `demo-api-w3-admin.ts`) gain `matterCount` in the tests-first pass of wave 4, before T-43 is built, as a `fixture`-class repair.

## 6. Auth, session and permissions
- **Library:** Better Auth, self-hosted, Postgres through the Drizzle adapter, mounted under `/auth`.
- **Allow-list.** Only six paths are routed to Better Auth: `POST /auth/sign-in/email`, `POST /auth/sign-out`, `POST /auth/request-password-reset`, `POST /auth/reset-password`, `POST /auth/change-password`, `GET /auth/get-session`. Every other path under `/auth/` answers 404 before Better Auth sees it: sign-up, user update, email change, user deletion, session listing, social sign-in, and whatever a later library version adds. The builder verifies the six path names and the option names against the current docs before coding (`disableSignUp`, `minPasswordLength`, `maxPasswordLength`, `resetPasswordTokenExpiresIn`, `revokeSessionsOnPasswordReset`, `password.hash/verify`, `session.expiresIn/updateAge`, `trustedOrigins`); if the pinned version names a path differently, the allow-list uses that name and the row in §5 is corrected by a ruling.
- **No sign-up.** Users exist only through the seed, the `create-admin` command (below) or an admin invitation.
- **Passwords:** 12 to 128 characters, hashed with **Argon2id** (`@node-rs/argon2`, memory 19 MiB, 2 iterations, parallelism 1) through Better Auth's custom hash hooks (ADR-5).
- **Session:** opaque token in a cookie: `HttpOnly`, `SameSite=Lax`, `Path=/`, host-only, `Secure` in production. Stored in `auth_session`. **Idle timeout 12 hours** (`expiresIn` 12 h, `updateAge` 1 h). **Absolute lifetime 7 days:** a session whose `created_at` is more than 7 days old is rejected and deleted, however recently it was used (ADR-17). The rule is enforced in two places that share one function: the session resolver, for every API route, and a Better Auth hook on the allowed `GET /auth/get-session` path, so that path cannot report an over-age session as valid or refresh it. Both limits run on the real clock (§2.5). Password reset, password change and `set-password` revoke the user's other sessions.
- **CSRF:** SameSite=Lax plus an `Origin` check: any request with a method other than GET, HEAD or OPTIONS whose `Origin` is not in `CORS_ORIGINS` is rejected with 403 before the handler runs. A request that carries a cookie but no `Origin` is rejected as well; a request with neither (a non-browser client) goes on to normal authentication.
- **Recovery:** "Ξεχάσατε τον κωδικό;" sends a single-use link valid 60 minutes. The response is the same whether or not the email exists.
- **Invitation:** an admin creates a user (`POST /users`). With mail enabled the user receives a single-use link valid 7 days and sets a password; receiving the link is the proof of the mailbox, so there is no separate email verification step.
- **Mail disabled** (`SMTP_URL` empty; expected on the demo): the invitation **still creates the user** and answers 201 with `inviteSent: false`; no mail is attempted. The admin screen then says that no email was sent and that the operator sets the first password with `node dist/cli/set-password.js <email>` (password read from standard input, 12 to 128 characters, never echoed or logged). That is how real colleagues get accounts on a demo without SMTP. `resend-invite` answers 409 `mail.disabled`, and the forgot-password page tells the user to contact the office's admin.
- **Mail that fails, mail that hangs** (wave 4, ADR-36). `POST /users/:personId/resend-invite` with mail enabled voids the earlier links, writes its `resend_invite` row and then sends. If the mail server does not take the mail, the answer is 502 `mail.failed` as problem+json, never 500: the earlier links stay void, the audit row stays, the log holds the error's class and code and nothing else, and the admin sees "Το email δεν στάλθηκε…" with a retry where the resend button is: in the edit dialog of that user ("Χρήστης: ‹name›") and, right after an invitation, in the invitation dialog. Both mount `apps/web/src/features/settings/users/ResendInvite.tsx`, which already shows the catalogue text of a problem code with a retry and a dismiss control, so the screen needs the text of the new code and no change of its own (AC-ADMIN-18). Repeating the resend is safe. The invitation itself (`POST /users`) keeps answering 201 with `inviteSent: false`. The SMTP client gives up by itself after 10 s without a connection, 10 s without the server's greeting, or 15 s without a byte on an open connection (`MAIL_TIMEOUTS` in `apps/api/src/modules/mail/mailer.ts`: code constants, like `UPLOAD_LIMITS`, not environment variables). Before wave 4 it had no limit, and a mail server that accepted the connection and said nothing kept the invited person's row locked for about 10 minutes, which blocked every edit of that user (ruling 2026-12-15T17:34:56.807Z).
- **First administrator** (wave 4, ADR-34; ruling 2026-12-15T23:17:58.303Z). On a database without a practice nothing could create one with `DEMO_MODE=false`: the seed refuses, `set-password` needs a login, sign-up is closed. `node dist/cli/create-admin.js --practice "<office name>" --name "<full name>" --email <address>` creates, in one transaction, the practice (time zone `Europe/Athens`), a login with a password, the person of kind `user` who is active and has the admin flag, and one audit row (§7). The password is read from standard input (the first line if piped, hidden if typed) or, with `--password-fd <n>`, from that file descriptor; it is never an argument, never printed and never logged, and it holds the rule of 12 to 128 characters. **It refuses, and changes nothing, on a database that already holds a practice or any person** (exit code 3): it is the command for the first minute of a server, not a second way to make admins, and it cannot be turned on the demo data. Two runs started at the same moment create one practice: the command takes a transaction-level advisory lock before it looks. It does not read `DEMO_MODE` and works with either value. Exit codes: 0 created · 1 refused password or failure · 3 a practice or a person exists · 64 usage (an unknown or missing option, or a password on the command line). The new practice has no categories and no templates; the administrator adds them in Ευρετήριο (§16, open items).
- **Public flags:** `GET /config` is the single source of `demoMode` and `mailEnabled`; `GET /me` carries neither.
- **AuthContext:** `{ personId, practiceId, isAdmin, authUserId }`, resolved from the session; a person with `active = false` is treated as signed out.

### 6.1 Permissions
| Capability | User | Admin |
|---|---|---|
| Read every client, matter, event, step, file, calendar and financial view | yes | yes |
| Create and edit clients, matters, events (own), steps, links, uploads, recorded invoices, payments | yes | yes |
| Create, regenerate and revoke the own calendar feed; download the own data | yes | yes |
| Edit or delete another user's event; change any rate; delete invoices and payments | no | yes |
| Categories, templates, users, externals, access log | read (no access log) | yes |
| Client export, client deletion, user removal | no | yes |

**Last-admin guard (one place, every path).** The practice must always have an active admin **who can sign in**. `peopleService.assertNotLastAdmin(tx, practiceId, personId)` (people module, T-23) locks the admin rows and throws 409 `people.last-admin` when the change would leave none. From wave 4 it counts only persons of kind `user` that are active, hold the admin flag **and can sign in, which means that their login has a password** (a credential account, as `loginsWithPassword` of the people module reads it). A login alone is not enough: a person record without a login does not count, and neither does an invited user who has not set a password yet, whether or not the invitation gave him the admin flag, because an invitation may never be used. Such a user counts from the moment he sets a password (AC-ADMIN-16; found by the review of T-24 and sharpened by the spec panel). It is called, in the same transaction as the change, by every route that can take an admin away: `PATCH /users/:personId` when it clears the admin flag or the active flag (T-23), and `DELETE /users/:personId` (T-24, which consumes the function from T-23 and depends on it). No other route changes those flags. An admin cannot deactivate or remove themself while they are the last one; with a second active admin they can.

**A removed person stays removed** (wave 4; found by the reviews of T-23 and T-24). Removing a user (§11.2) deletes the login and sets the person inactive; the record stays for the entries it authored. `PATCH /users/:personId` for a person of kind `user` without a login refuses a request that carries `active: true` or `isAdmin: true` with 409 `person.removed` and changes nothing. Name, initials, role title, office and rate stay editable (rectification). A user who was only deactivated keeps the login and can be made active again, as before. Whoever comes back after a removal is invited as a new user (AC-ADMIN-15).

## 7. Audit log
- **What is recorded, one row each:** every detail read (client card, matter page, timeline page, attachment download), every aggregate view (Σήμερα, Φάκελοι, lookup, calendar, finance, and the lists `GET /clients` and `GET /people`, which carry names and emails; `action = view`, `entity_type` = the view name), every write (create, update, delete, complete, reopen, archive, quick time, upload), every export and deletion, every calendar-feed creation, regeneration, revocation and fetch, sign-in, failed sign-in, sign-out, and every admin action (category, template, invite, user edit, rate change, deactivation, removal, external associate).
- **Not recorded:** reads of reference data that hold no personal data: `GET /categories`, `GET /templates` and `GET /practice/summary` (counts and the names of categories and templates). `GET /business-date` (wave 3) is not recorded either: it answers one date and reads no table (ADR-27). The `matterCount` of a category (wave 4, §5.5) is a count and changes nothing here. **Until wave 4** the matter page and Νέος φάκελος took their date from `GET /today`, so each of them opened added one `view` row named `today` for a Σήμερα that nobody opened. From wave 4 they ask `GET /business-date` and the access log no longer overstates the views of Σήμερα (AC-UX-7, AC-NEWM-12). No real view ever went unrecorded, and the rows written before stay: audit rows are never changed. A repeated complete or reopen that changes nothing writes no row (§4.1). Scope of the two lists and of the reference data: ruling 2026-12-14T23:41:19.804Z.
- **Row content:** time, actor, action, entity type and id, client id, matter id, IP, request id, and `meta` with changed **field names** and counts only. No names, titles, note text, search terms or attempted passwords. A failed sign-in stores the IP and nothing about the attempted account.
- **Names of a write row** (as built in waves 1 and 2; stated for wave 3): `action` is a member of `AUDIT_ACTIONS` (`packages/shared/src/audit.ts`) and `entity_type` is the singular entity name, not the table name: `invoice`, `payment`, `category`, `template`, `person` (users and external associates alike), with the row's id as `entity_id`. One request writes one row. Recording or deleting an invoice or a payment is `create` or `delete`; creating a category, a template or an external associate is `create`; the invitation (route key `userInvite`) is `invite` on `person`. `PATCH /users/:personId` writes a single row whose action is `deactivate` when the request clears the active flag, otherwise `rate_change` when it changes the rate, otherwise `update`; `meta` carries every changed field name in each case, in the form the wave 1 and 2 writes use. **One exception, as built in wave 3 (W3-INT-3) and stated at the spec touch before wave 4:** deactivating a user who has a calendar feed writes two rows in the same transaction, first `feed_revoke` on `calendar_feed` for that person and then `deactivate` on `person`, because the deactivation removes the feed (§4.10) and a removed credential is always recorded. A user without a feed gets the one `deactivate` row (AC-AUDIT-11).
- **A replayed request writes no row** (wave 4, §4.2): the row of the first request stands for it.
- **`create-admin`** (wave 4, §6) writes one row in its transaction: action `create`, entity type `person`, the id of the new person, no actor (the system) and no IP, with `meta` `{ "fields": ["fullName", "email", "isAdmin"], "source": "create-admin" }`.
- **Fail closed:** a write is audited in the same transaction. A read is audited before the response is sent; if the audit insert fails, the request fails with 500 and returns no data.
- **Immutability:** a trigger rejects every `UPDATE`. A trigger rejects `DELETE` of rows whose `at` is younger than the database's `now()` minus 24 months; the retention job compares against the same database clock, never against `FIXED_NOW`. There is no API to change or delete audit rows, and the table has no foreign key, so client deletion does not remove audit rows.
- **Viewer:** `GET /audit` (admin), newest first, filter by client, actor and date range, 100 rows per page. Shown in Ευρετήριο › Καταγραφή πρόσβασης.

## 8. File storage
- **Driver:** `STORAGE_DRIVER=s3` (Garage, production), `fs` (a local directory; development, tests and e2e only; refused in production) or `off` (uploads answer 503 `storage.unavailable`; health reports `"storage":"off"`). Default: `s3` when `S3_ENDPOINT` is set, otherwise `off`. The code of wave 2 defaults to `off` whenever `STORAGE_DRIVER` is unset, also with the S3 variables present, so a server set up for Garage would run with uploads off and nothing would say so. The rule written here stands and T-29 changes the code (AC-OPS-3, ADR-30); with `S3_ENDPOINT` set and the bucket or a key missing the API refuses to boot.
- **Limits:** 20 MB per file (`UPLOAD_MAX_BYTES`); 10 files per event; 5 GiB per practice (`STORAGE_QUOTA_BYTES`). At most 4 uploads of a practice are received at a time and 16 more wait (§5.1). Caddy accepts request bodies up to 25 MB (`MAX_BODY_SIZE`), which leaves room for a 20 MB file and its multipart framing (AC-OPS-5). The api service receives the same `MAX_BODY_SIZE` and refuses to boot if `UPLOAD_MAX_BYTES` plus 64 KiB of multipart framing does not fit into it (as built by T-29 in `apps/api/src/config/env.ts` and held by its builder test; §17).
- **Allowed types, decided from the bytes, not the extension** (`file-type`): PDF; DOCX, XLSX, PPTX; legacy Office and Outlook files (compound file: DOC, XLS, PPT, MSG); JPEG; PNG; and plain text limited to the extensions `.txt` and `.eml` when the content is valid UTF-8 without NUL bytes. Everything else is rejected with 415.
- **Integrity:** files are stored byte-identical and their SHA-256 is recorded. Images are **not** re-encoded and metadata is not stripped, because an attachment may be evidence (ADR-7).
- **Keys:** `p/<practice_id>/c/<client_id>/m/<matter_id>/<attachment_id>`. No file names in keys. The original name is kept in the database with path separators and control characters removed.
- **Download:** only through `GET /attachments/:id/download`, with a session, streamed by the API with `Content-Disposition: attachment` (RFC 5987 `filename*` for Greek names), the stored content type and `X-Content-Type-Options: nosniff`. Each download is audited. Garage is never exposed and no signed URL is issued.
- **Deletion:** deleting an attachment, an event or a client removes the objects as well as the rows. Rows go inside the transaction and stored objects only after it has committed (as built in wave 2; rulings 2026-12-15T05:58:17.764Z and 2026-12-15T06:25:49.371Z). An event delete hook, `EventDeleteHook = (tx, eventId) => Promise<void | AfterCommit>`, touches rows only and may return an after-commit callback, which the route runs after COMMIT. `attachmentsService.deleteForClient(tx, practiceId, clientId, deps)` returns `{ count, afterCommit }` for the client deletion of T-24. A deletion that is rolled back therefore never loses a file. A failed object removal is reported by attachment id (never by key or file name, §2.4) and leaves an orphaned object; nothing sweeps orphans in v1 (TASKS.md, "Harden / later"). No storage call is made inside a database transaction.
- **Links:** Dropbox and email references are stored URLs (`event_links`) or a Dropbox path on the client and the matter (`dropbox_ref`; a path is opened as `https://www.dropbox.com/home/<path>`). Nothing is fetched from Dropbox.
- **Checked on the production stack:** the `prod` CI job boots the stack with the `storage` profile, initialises Garage and runs `node dist/cli/storage-check.js` in the api container: one object written, read back byte-identical and deleted through the S3 driver. That job (GitHub Actions, Linux) is the only automatic place where the S3 driver meets a real Garage; the local gate never does. AC-OPS-6 itself checks what can run everywhere: the wiring of the smoke script and of the job, and the logic of `storage-check` against an in-memory store (§12.3). Tests and local development keep the `fs` driver (ADR-9).

## 9. Seed data
- Command: `pnpm db:seed` locally, `node dist/seed.js` in the api container. Steps are files in `apps/api/src/seed/steps/`, run in name order.
- **Content:** exactly the prototype's `DATA` object (`.forge/design/web/selected/prototype/index.html`): practice "Θεοδωρίδου & Συνεργάτες", 6 users (Μαρία Θεοδωρίδου is the admin), 5 external associates, 13 categories in 5 groups, 9 templates with 39 steps (offsets, default owners, deadline flags and "Πώς" notes from the prototype's template block), 11 clients, 18 matters (13 active, 5 archived) with their codes, 37 events, 33 steps (30 open, 3 done) in their chains, 16 Dropbox links, and 10 uploaded placeholder files (wave 2; one small valid PDF and one small valid DOCX stored under the prototype's file names).
- **Additions to the prototype data:** the template "Αποδοχή κληρονομιάς" gets the named date "Ημερομηνία θανάτου" and its step "Δήλωση φόρου κληρονομιάς (myPROPERTY)" is anchored to it with +6 months (its own "Πώς" note says so). Matter Φ-2026/045 (Nordwind) gets a rate override of €180 per hour. Finance: the 7 prototype invoices with their payments (Α-0405 partly paid: €2 000,00 received three days before the reference day) plus 4 older paid invoices so that six months of receipts exist: Α-0352 (net €7.900,00, paid in July), Α-0358 (net €3.400,00, paid in August), Α-0364 (net €9.150,00, paid in September) and Α-0371 (net €10.300,00, paid in October), each paid in full with 24 % VAT. Their amounts are chosen so that the receipts of July to October come close to the prototype's S-WEB-15a figures (9.840, 4.210, 11.350 and 12.780 €).
- **Relative dates:** every seed date is stored as a day offset from the prototype's "today" (14/12/2026) and written as `seed day + offset`. Therefore on the day of seeding Σήμερα shows 2 overdue, 6 for today and 11 for the next four days, whatever the date. Matter codes keep the prototype's sequence numbers; the year in the code is the year of the shifted opening date, and `matter_counters` is set accordingly.
- **Finance figures are computed, not copied.** The prototype's finance tables were typed by hand and do not follow from its 37 events. With the seed on 14/12/2026 the statement shows: December 19 ώ 50′ billable worth €2.309,17, non-billable 0′, receipts €5.844,00, outstanding €7.647,20 with VAT. Receipts per month, July to December 2026: €9.796,00, €4.216,00, €11.346,00, €13.578,00, €5.084,00 and €5.844,00 (AC-FIN-6; the seed as shipped in wave 1 is the reference, ruling of 15 Dec 2026).
- **Users and passwords:** all six users get the password from `SEED_USER_PASSWORD` (at least 12 characters; the seed refuses to run without it). No password is written in the repository. The sign-in form is never prefilled.
- **Guards:** the seed refuses to run when the practice already has clients, unless `--reset` is given. `--reset` deletes all business data and re-seeds, and needs **both** `DEMO_MODE=true` **and** the data guard (`assertDemoData`): every login, person and client email in the database is on a reserved fictional domain (`.example` or `.test`) and the practice name equals the demo name; otherwise it exits non-zero and deletes nothing (ruling 2026-12-14T23:51:04.355Z). The e2e global setup seeds only a database whose name ends in `_test`. The production `.env.example` does not ship `DEMO_MODE=true` (T-29).
- **Demo marker:** with `DEMO_MODE=true`, `GET /config` reports `demoMode: true` and every signed-in page shows "Περιβάλλον επίδειξης: μην καταχωρίζετε πραγματικά στοιχεία πελατών."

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
| Erasure (a staff user) | Admin removes the user: login credentials, sessions, calendar feed and email are deleted and the person is set inactive. The name stays on authored entries, which are the practice's business record. Guarded by the last-admin rule, and a removed person cannot be made active or admin again (§6.1). |
| Rectification | Clients, matters, events and people are editable. |
| Information | `/legal/privacy`, `/legal/terms`, `/legal/cookies`. |

### 11.3 Roles, lawful basis, DPIA
- Controller: the law office. Processor: the hosting operator. The office's clients and third parties named in matters are the data subjects.
- Matter notes and files can contain special-category data. The controller's basis is Art. 6(1)(b) and (f) and Art. 9(2)(f) GDPR (legal claims). This is stated in `/legal/privacy` and must be confirmed by the controller.
- DPIA: not triggered by the demo, which holds fictional data only. A DPIA screening by the controller is a precondition for real data (§11.4).

### 11.4 Before any real client data (manual, not acceptance criteria)
1. A lawyer reviews the 9 templates (step order, "Πώς" notes, deadlines) and marks them reviewed.
2. Commercial agreement and IP ownership settled. By ruling (ruling 2026-12-14T18:08:23.996Z) this conversation is due **before wave 2 starts**, not before the build as DEFINE said.
3. Data-processing agreement signed; subprocessor list fixed (`docs/dpa-template.md`, `docs/subprocessors.md`).
4. EU-owned host chosen; disk encryption at rest on the VPS; encrypted off-host backups (`AGE_RECIPIENT`, `RCLONE_REMOTE`) and one passed restore drill with RPO 24 h and RTO 2 h (AC-OPS-2, deferred by ruling 2026-12-14T18:08:23.947Z).
5. EU mail provider for `SMTP_URL`.
6. DPIA screening; the bar association asked about cloud storage of client files.
7. Decision on malware scanning of uploads; external security review against OWASP ASVS level 1.
8. The accountant confirms that recording invoices sits outside the myDATA obligation.
9. Name and trademark check (Nomodesk is rated risky).
10. Decision on the iCal feed with real data: step titles leave the server to every device that holds a feed URL, and to Apple when a calendar is subscribed through iCloud (§4.10).
11. `DEMO_MODE=false` and a fresh database, on which the practice and its first administrator are created with `node dist/cli/create-admin.js` (§6; wave 4).
12. One run of `bash deploy/smoke-local.sh` by the operator on a machine with Docker, on the release commit, with its passing output kept with the release notes: the production images built, the stack booted with the `storage` profile, Garage initialised and `storage-check` passed. The `prod` job of CI runs the same script on every push; this is the operator's own check before the first deploy.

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
| Sign-up | no | Single practice, no sign-up (DEFINE scope; fixed decision 2). AC-AUTH-6 proves it is closed. The first administrator of a fresh server comes from `create-admin`: AC-OPS-8, AC-OPS-9. |
| Sign-in · **sign-out** | yes | AC-AUTH-1, AC-AUTH-2, AC-AUTH-4, AC-ACCT-1 |
| Password recovery | yes | AC-AUTH-7 to AC-AUTH-9, AC-AUTH-13, AC-AUTH-18, AC-AUTH-22 |
| Email verification | by invitation | The set-password link proves the mailbox: AC-ADMIN-6. Without SMTP: AC-ADMIN-13. |
| Account settings | yes | AC-ACCT-2, AC-ACCT-3 |
| Account deletion · data export (GDPR) | yes | AC-ADMIN-12 (staff user), AC-GDPR-6 (own data), AC-GDPR-1 to AC-GDPR-5 (client) |
| Roles and permissions | yes | AC-PERM-1 to AC-PERM-5, AC-ADMIN-1, AC-ADMIN-9 |
| Tenant isolation | no | Fixed decision 2. Hedge only: AC-DATA-1. |
| Empty / loading / error states · 404 / 500 | yes | AC-UX-1 to AC-UX-4, AC-TODAY-3, AC-CLIENT-2, AC-MATTER-7, AC-NEWC-1, AC-LOOKUP-6, AC-NEWM-4 |
| Legal pages (terms, privacy, cookies) | yes | AC-LEGAL-1, AC-LEGAL-2 |
| Transactional emails | yes | AC-MAIL-1, AC-ADMIN-6 |
| Admin audit log | yes | AC-AUDIT-1 to AC-AUDIT-11, AC-ADMIN-11 |
| Local run (`pnpm dev`) and README quickstart | yes | AC-SCAF-5 (starts both servers) |

### 12.3 Non-functional requirements (each line maps to an AC)
| NFR / limit | Target | AC |
|---|---|---|
| p95 server latency of `/today`, `/register`, `/clients/:id`, `/matters/:id` on seeded data | ≤ 300 ms, measured through `app.inject` after 10 warm-up calls, 50 timed calls, one worker | AC-NFR-1 |
| Authenticated request rate | 300 per minute per person | AC-NFR-2 |
| JavaScript transferred | ≤ 250 kB on `/signin`, ≤ 450 kB on `/today` (compressed) | AC-NFR-3 |
| Safari engine | smoke journey passes on WebKit | AC-NFR-4 |
| Lighthouse on `/signin` | performance, accessibility, best practices ≥ 90 (desktop, median of 3) | AC-NFR-5; the gate step `lighthouse` runs the same `e2e/lighthouse.mjs` |
| Time to the magic moments | client card ≤ 3 clicks and ≤ 10 s after first sign-in; Σήμερα ≤ 3 s after sign-in; lookup to client card ≤ 3 s; stepped new matter in 3 clicks and 1 field | AC-MAGIC-1 to AC-MAGIC-4 |
| WCAG 2.2 AA | zero axe violations on every screen; keyboard models as designed | AC-A11Y-1 to AC-A11Y-4, AC-LOOKUP-7, AC-CAL-2, AC-STEP-2, AC-STEP-4 |
| Small screens | no horizontal scroll at 390 px; all destinations reachable | AC-RESP-1 to AC-RESP-3, AC-NAV-2 |
| Sign-in attempts | 5 failures per 15 minutes per email and IP | AC-AUTH-3 |
| Password reset requests | 3 per hour per email and IP | AC-AUTH-13 |
| Client exports | 5 per hour per person | AC-GDPR-9 |
| Calendar feed | 60 fetches per hour per token; 30 unknown-token requests per hour per IP | AC-ICAL-5 |
| Calendar feed token | at least 43 URL-safe characters, stored as a hash, 404 once revoked | AC-ICAL-1, AC-ICAL-3 |
| Session idle timeout | 12 hours | AC-AUTH-5 |
| Session absolute lifetime | 7 days | AC-AUTH-21 |
| Password length | 12 to 128 characters | AC-AUTH-10 |
| Reset link lifetime | 60 minutes, single use | AC-AUTH-8, AC-AUTH-9 |
| Invitation lifetime | 7 days, single use | AC-ADMIN-6 |
| Auth surface | six allowed paths, 404 for the rest | AC-AUTH-6 |
| Upload size | 20 MB per file | AC-FILE-2 |
| Upload types | allow-list by content | AC-FILE-3, AC-FILE-4 |
| Files per event | 10 | AC-FILE-6 |
| Storage quota | 5 GiB per practice | AC-FILE-5 |
| JSON body size | 1 MB | AC-SEC-5 |
| Field lengths (§5.2), template size | as listed | AC-LIM-1, AC-ADMIN-4 |
| Links per event, URL length and scheme | 10; 2 048; https, http, message | AC-DOM-13, AC-LINK-2 |
| Timeline page size | 50 default, 100 maximum | AC-MATTER-2 |
| Audit page size | 100 | AC-AUDIT-8 |
| Audit retention | 24 months, on the database clock | AC-AUDIT-2, AC-AUDIT-9 |
| Calendar range | 62 days (API); feed window 30 days back to 365 days ahead | AC-CAL-6, AC-ICAL-6 |
| Lookup results | 5 clients and 6 matters; query ≤ 100 characters | AC-LOOKUP-8 |
| One-click time | 15 or 30 minutes; one event per step, author and day | AC-TIME-2, AC-TIME-3 |
| Matter code uniqueness under concurrency | no duplicates | AC-NEWM-7 |
| Last active admin | cannot be demoted, deactivated or removed | AC-ADMIN-9 |
| Security baseline · weak secrets rejected in production | as §11.1 | AC-SEC-1 to AC-SEC-8, AC-PERM-1 |
| Production environment wiring · feed token kept out of the edge log | every required variable reaches the api service | AC-OPS-1 |
| Backups RPO 24 h / RTO 2 h · restore drill | deferred by ruling 2026-12-14T18:08:23.947Z; required before real data | AC-OPS-2 (later) |
| Crash-free rate (mobile) | not applicable | no mobile app |
| Quick-time entry per step, author and business day | at most 1 440 minutes; above it 409 `time.day-limit` | AC-TIME-6 |
| Wait for the business date on the matter page | 3 s, then plain dates and the notice with retry; never the browser clock | AC-UX-5 |
| Ready screen lists | first 7 category names and first 6 template names, then "και N ακόμη" | AC-READY-2 |
| Business-date route | `GET /business-date` answers the date with `Cache-Control: no-store`, 0 audit rows; 401 without a session | AC-DATE-1 |
| Business date for the matter page and Νέος φάκελος from that route | 1 request to `GET /business-date`, 0 requests to `GET /today`, under the 3 s rule of AC-UX-5; wave 4 | AC-UX-7, AC-NEWM-12 |
| Text in request bodies and queries | no NUL, control character or lone surrogate; 400 naming the field | AC-LIM-2, AC-LIM-3 |
| Storage driver default | `s3` with `S3_ENDPOINT` set, otherwise `off`; boot refused with the bucket or a key missing | AC-OPS-3 |
| Node runtime | major 24 in `.nvmrc`, `engines`, both images and CI | AC-OPS-4 |
| Edge request body · demo flag | 25 MB at Caddy, above the 20 MB upload limit; no `DEMO_MODE=true` in the deployment files | AC-OPS-5 |
| S3 driver on the production stack | 1 object of 1 MB written, read back byte-identical and deleted against Garage. The round trip against Garage runs in the `prod` job of GitHub CI on every push and in the operator's `deploy/smoke-local.sh` run (§11.4, item 12); it never runs in the local gate. AC-OPS-6 proves the two things that run everywhere: that the smoke script and the `prod` job are wired to do it, and that `storage-check` does the round trip correctly against an in-memory store. The evidence for Garage itself is a green `prod` job on the release commit | AC-OPS-6 |
| Link order and chain integrity in the database | links keep the order sent; a step cannot point at a chain of another matter | AC-LINK-3, AC-DATA-3 |
| Repeated write under an `Idempotency-Key` (one-click time, entry create) | key of 16 to 64 characters, scoped to person and route; a replay within 24 hours gets the stored answer and writes 0 rows; another request under the same key answers 409; a refused request stores nothing; 2 requests at once write once | AC-IDEM-1, AC-IDEM-2, AC-IDEM-3, AC-IDEM-4, AC-IDEM-6, AC-CONTRACT-7 |
| Answers stored under an `Idempotency-Key` | kept 24 hours on the database clock, then replaced or deleted; gone with their entry and its matter | AC-IDEM-5, AC-DATA-4 |
| First administrator of a fresh server | 1 practice and 1 admin on a database without any; exit code 3 and 0 changes if a practice or a person exists; password of 12 to 128 characters from standard input or a file descriptor only | AC-OPS-8, AC-OPS-9, AC-OPS-10 |
| Last active admin, counted with a password · removed person | 1 active admin whose login has a password always remains (a pending invitation does not count); a removed person is never made active or admin again | AC-ADMIN-16, AC-ADMIN-15 |
| Mail client time limits · failed resend | 10 s to connect, 10 s for the greeting, 15 s idle; a resend the mail server does not take answers 502 `mail.failed` | AC-MAIL-2, AC-ADMIN-17 |
| Calendar feed path | only `/ical/<token>/nomodesk.ics` as sent is served; 404 for every other spelling, counted against the 30 unknown-token requests per hour of the IP, with the token in 0 log lines; checked on the production stack | AC-ICAL-8, AC-ICAL-9 |

### 12.4 Delivery
- **CI mode:** `github` (as in `.forge/state.json`). GitHub Actions on the private repository `panoramix32/nomodesk` runs the jobs `gate`, `security` and `prod` on every push; `.forge/state.json` records the run on `cf58055`, the wave 2 commit, as passed. Linux CI is the authority: the `gate` job for the full gate on PostgreSQL 17, the `prod` job for the image build and the production smoke run, which the build machine cannot run because the image registries are blocked there (ruling 2026-12-14T19:49:39.279Z). The local `full` gate is the check before a push.
- **Tests:** tests-first files carry the AC ids and live in `apps/api/test/ac/`, `apps/web/test/ac/`, `packages/shared/test/ac/`, `packages/repo-checks/test/` and `e2e/tests/`. Builder tests are co-located next to the source and carry no AC id. Unless a criterion says otherwise, tests run with `FIXED_NOW=2026-12-14T09:00:00+02:00` and the demo seed; expiry, rate-limit and retention tests use the real clock (§2.5).
- **Waves:**

| Wave | Demonstrable outcome | Cards | L / M / S | High risk | Budget |
|---|---|---|---|---|---|
| 0 Scaffold | `pnpm dev` runs web and api; health, error model, default-deny, schema, contract, tokens and shell are in place | T-1 to T-5 | 3 / 2 / 0 | T-2, T-3, T-5 | 8.9 M |
| 1 First look (**design direction check**) | Sign in on seeded data: Σήμερα with one-click time, Φάκελοι, client card, matter page with timeline and steps; audit log running | T-6 to T-14 | 1 / 8 / 0 | T-6, T-7, T-8, T-11 | 10.3 M |
| 2 Daily work | Log entries with time, links and files; lookup palette; new client; new matter from a template; step editing | T-31, T-32, then T-15 to T-21 | 3 / 6 / 0 | T-31, T-16, T-18 | 12.9 M |
| 3 Office and compliance | Ημερολόγιο with the iCal feed, Οικονομικά, Ευρετήριο with admin functions, client export and deletion, legal pages, production wiring; and, by the spec touch before wave 3, contract hygiene, migration `0001`, the business-date route, entry links and file removal, the lookup client step | T-22 to T-30, T-33 to T-42 | 1 / 15 / 3 | T-22, T-23, T-24, T-28, T-29, T-30, T-33, T-34, T-35, T-37, T-38 | 18.5 M |
| 4 Closing the open decisions | One-click time and entry create are answered once (`Idempotency-Key`); the matter page and Νέος φάκελος read `GET /business-date`; `create-admin` sets up a fresh server; a removed person stays removed and the last admin can sign in; a failed resend answers 502 and mail cannot hang; only the canonical feed path is served; and three misses against the design and this spec: matter counts on Κατηγορίες, the calendar view in the address, the payment dialog's refusal | T-43 to T-50 | 0 / 7 / 1 | T-43, T-44, T-45, T-46, T-47 | 7.4 M |
| **Total** | | 50 cards | 8 / 38 / 4 | 26 | **58.0 M** |

- **No budget stop.** By the user's decision (ruling 2026-12-14T18:12:24.692Z) all waves, the fifth included, are built in sequence and the orchestrator raises the phase budget when needed, citing his words. None of the levers of the first draft is applied.
- **Direction check after wave 1.** The built screens of wave 1 are shown to the user and his words are recorded. It informs him; **it no longer blocks wave 2** (ruling 2026-12-14T18:12:24.692Z). If he objects after wave 2 has started, the UI of both waves is reworked.
- **Commercial and IP checkpoint** (ruling 2026-12-14T18:08:23.996Z): the conversation with Maria is due before wave 2 starts. It is the user's action and is reported at the direction check; under the later ruling it does not stop the build.
- **Parallelism:** up to 3 builders in every wave. Wave 0: T-1, then T-2 and T-3, then T-4 and T-5. Later cards depend only on earlier waves, except T-10 (after T-6), T-16 (after T-15), T-20 (after T-19 and T-21), and the cards of wave 3, whose order is given below. Wave 2 since the amendment of 15 Dec 2026: T-31 and T-15 first; then T-32, T-17 and T-18 (after T-31) and T-16 (after T-15); then T-19 and T-21 (after T-32); then T-20. Wave 3 since the spec touch before it, in rounds of three: T-33, T-22, T-30; then T-34 and T-35 (after T-33) with T-23; then T-37 (after T-30), T-27, T-26; then T-25 (after T-37) with T-39 and T-38 (after T-27); then T-24 (after T-22, T-23 and T-34), T-36, T-41 (after T-33); then T-28, T-40, T-29; then T-42 (after T-29). All 19 scopes are disjoint. Wave 4 in three rounds: T-43, T-45 and T-49; then T-44, T-46 and T-48 (all after T-43); then T-47 (after T-45) and T-50 (after T-43). Its 8 scopes are disjoint.
- **Wave 3 after the spec touch of 15 Dec 2026.** Cards were made smaller because builders and test-engineers have turn limits and T-19 and T-21 of wave 2 each needed 3 attempts: T-37 out of T-25, T-38 and T-39 out of T-27 (ADR-29), T-40 out of T-28, T-42 out of T-29. The tests-first set of wave 3 (75 criteria) is written in 4 test-engineer scopes, listed in TASKS.md. Two preconditions were met by the orchestrator before the tests-first pass of wave 3, each under a ruling: three empty message namespaces (`ical`, `settingsTemplates`, `settingsUsers`) registered in the namespace index, which is one explicit list that no card can share; and the build machine moved to Node 24 (§16). The third, the user's approval of the edit of the frozen AC-UX-5 test, had not been given when the set was ready to be frozen: its fallback was applied by a ruling, AC-UX-7 and AC-NEWM-12 are deferred with the approval pending, and T-41 does not change the business-date hook (§16). The frozen web fixtures gain the handler for `GET /business-date` and `nextStep` on lookup clients in the tests-first pass, as a `fixture`-class repair, before T-33 is built.
- **Wave 1 web fixtures and the amendment.** `apps/web/test/fixtures/demo-api.ts` and `demo-data.ts` (frozen with wave 1) parse their answers with the shared schemas. The test-engineer adds the new required fields of §5.3 to them in the wave 2 tests-first pass, **before T-31 is built**, as a `fixture`-class repair recorded with `forge-state tests repair`; no assertion, title or test count changes.
- **Wave 4 (spec touch of 16 Dec 2026 after wave 3).** Cause: the user's decision of 15 Dec 2026, 17:46 Europe/Athens, «Προχώρησε με τις συστάσεις σου» (ruling 2026-12-15T15:46:15.571Z: the Idempotency-Key comes into v1, the edit of the frozen AC-UX-5 test is approved, removing a staff user gets no screen in v1), and the rulings recorded during wave 3. The tests-first set of wave 3 was frozen by then, so both changes, and what the reviews of wave 3 left open, are one small wave after it. Three preparations before its tests-first pass (TASKS.md, wave 4): the orchestrator records `build.allowedTestEdits` for `apps/web/test/ac/step-editing.test.tsx` with those words; the test-engineer makes that one edit (§14, amendments of 16 Dec 2026, item 2) and the `fixture`-class repair of the two frozen fixtures that parse categories (§5.5); and the build budget is raised for the 7.4 M of the wave (6.8 M before the panel fold; T-49 grew from S to M with AC-NEWM-13). No dependency is added. What was weighed for this wave and left out is in §16.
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
| S-WEB-23 | "Συνδρομή iCal" panel on Ημερολόγιο: create, copy once, regenerate, revoke | DEFINE integrations; the prototype showed a fixed iCal line on S-WEB-16c |

**Additions inside designed screens:** author field and "Προθεσμία" checkbox in the composer; "Προθεσμία" checkbox in step editing; named-date fields on Νέος φάκελος and on the matter page; "not yet reviewed" notice and "mark reviewed" on templates; "Καταγραφή είσπραξης" on an invoice row; month navigation on Ημερολόγιο; "Μενού" button below 820 px; demo-environment notice; edit forms for client and matter details; archive and reopen on the matter page; invite, edit and deactivate on the users tab; the closing line "Πελάτες χωρίς ενεργό φάκελο" on Φάκελοι; "Αναίρεση" on the step-completed toast; from wave 3: link editing and the removal of single files in the entry edit form, the client's next step on the client rows of the lookup (it is in the prototype's palette and was not built in wave 2), and full names in the composer's owner select; from wave 4: the count of matters beside the count of templates on every row of Κατηγορίες, which the prototype shows (S-WEB-16a) and wave 3 did not build, and the notice for a practice without categories on Νέος φάκελος and on the ready screen (§4.11).

**Changed against a designed screen (wave 3):** the four sections of Ευρετήριο (S-WEB-16 a to c, S-WEB-19) are four routes under one layout. The strip looks as designed; it is a navigation of links with `aria-current="page"`, not a tablist (ADR-29).

**Excluded:**
| Screen or state | Reason |
|---|---|
| S-WEB-1 "demo credentials prefilled" | A prefilled password on a public page is an open door. The form is empty; credentials are handed over separately. |
| S-WEB-9 (a and b) | Open design issue 4: one way to pick a matter. The header button opens the Σήμερα picker (AC-TL-7). |
| The fixed iCal line on S-WEB-16c | Replaced by the per-user panel S-WEB-23: a feed URL is a credential and must not sit on a page every user can read. |
| The pen button ("Γράψτε τι έγινε") on the agenda rows of S-WEB-13 | The prototype draws it there because the agenda reuses the row of Σήμερα, and pressing it does nothing on that screen: the composer exists only in the Σήμερα view. The design notes claim +15′ and +30′ for the calendar rows and nothing more, and no criterion asks for it. Hosting the composer on a third screen, with its drafts, uploads and unknown-outcome panel, is new work and not a miss: first change request after the release (§16). |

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
| ADR-15 | Two clocks: `FIXED_NOW` pins the business calendar only; expiry uses system time and audit retention uses database `now()` | One injectable clock for everything | Better Auth and the database trigger cannot see an injected clock; mixing them made a retention test turn red as real time passed (panel finding B2) | Better Auth accepts an injected clock |
| ADR-16 | Only six Better Auth paths are routed; the rest of `/auth/*` answers 404 | Mount the catch-all and rely on library options | The library ships endpoints this product does not offer (sign-up, delete user, change email); an allow-list fails closed when the library grows | — |
| ADR-17 | Absolute session lifetime of 7 days enforced in the session resolver and, through a Better Auth hook, on `GET /auth/get-session` | Idle timeout only | A session kept warm must still end; the library has no absolute cap | — |
| ADR-18 | The last-admin guard is one function, `peopleService.assertNotLastAdmin` (T-23), called by `PATCH /users/:personId` and by `DELETE /users/:personId` (T-24, which depends on T-23) | Each route with its own check | The removal route sat in a different card from the guard, so the last admin could delete herself (panel finding B3) | — |
| ADR-19 | Full scope stays in v1: GDPR tooling, legal pages, editors, week view, p95 and bundle budgets, Lighthouse, iCal feed | The proportionality cut recorded earlier the same day | User decision ruling 2026-12-14T18:12:24.692Z, which supersedes the cut | — |
| ADR-20 | With mail disabled an invitation still creates the user; the operator sets the first password with the CLI | Refuse invitations without SMTP | Real colleagues must be able to get accounts on a demo that has no mail provider | SMTP is configured |
| ADR-21 | The iCal feed is a per-user URL with a random token stored only as a hash, on a public route that answers 404 for anything it does not recognise; content is limited to step titles and matter codes | HTTP basic auth (Mac Calendar supports it, but the password would be the account password); one office-wide feed; signed expiring URLs (calendar clients cannot refresh them) | A subscription URL is the only thing calendar clients handle well; hashing, one-time display, rate limits, audit and instant revocation bound the damage of a leaked link | Real data: §11.4 item 10 |
| ADR-22 | Lighthouse runs through `runLighthouse` in `e2e/lighthouse.mjs`, created in wave 1 with the sign-in page, and is proven by a Playwright test with its own AC id | A gate step only; creating the script in wave 0 | ac-trace reads test titles, not gate steps; in wave 0 there is no `/signin` to audit | — |
| ADR-23 | In wave 2 the write routes of clients and matters live in sibling modules, `apps/api/src/modules/clients-write/` (T-17) and `apps/api/src/modules/matters-write/` (T-18); `clients/` and `matters/` stay the read models and are owned by T-31 in that wave | Both cards editing `clients/` and `matters/` one after the other; a second route file per module | The loader registers exactly one `routes.ts` per module directory, T-31 must change the read handlers first, and one file may have one owning card per wave (spec check). Separate directories keep the three cards' scopes disjoint and the read services from growing further | The modules are merged or renamed in a harden pass |
| ADR-24 | T-31 is the only wave 2 owner of `packages/shared/src/**` and `packages/api-client/src/**` (T-18 no longer lists them) | Hand the contract from T-31 to T-18 inside the wave | One owner per file per wave; a contract correction found later in wave 2 is made by re-opening T-31 under a ruling, never from another card | Wave 3: the owner is T-33, not T-23 (ADR-31) |
| ADR-25 | The business date travels in the response of every screen that words due dates (`businessDate` on the register, the client card and the lookup; `date` on Σήμερα); the matter page is the one exception left | A separate `GET /today` per screen, as built in wave 1 | A second request delayed the client card, failed on its own and wrote a `today` view row in the access log for a screen that was never opened | Closed by ADR-27 once its web half is built: the matter page and Νέος φάκελος then ask `GET /business-date`, and no screen asks `GET /today` for the date. Until wave 4 the exception stood and both asked `GET /today`; the web half is built in wave 4 (T-49), after the user's approval of 15 Dec 2026, 17:46 |
| ADR-26 | Wave 3 carries exactly one follow-up migration, `0001`, owned by T-34: `event_links.position`, a unique `(id, matter_id)` on `chains`, and the foreign key `actions(chain_id, matter_id)` to `chains(id, matter_id)` | Keep the link order in the generated ids; guard chain and matter in application code only | The order of an entry's links depended on how their ids happen to sort (ruling 2026-12-15T05:58:17.764Z), and a step attached to a chain of another matter was kept out by the handlers alone. One owner of `apps/api/drizzle/**` per wave keeps the journal free of conflicts (ADR-4) | A second schema change is needed in v1: it goes into the same card under a ruling. It came after that card was done, with wave 4: ADR-37 |
| ADR-27 | The matter page and Νέος φάκελος take the business date from `GET /business-date`, a signed-in read that is neither recorded nor cached. Status on 15 Dec 2026: the route and its contract are built in wave 3 (T-33, T-35); the web half was deferred with the user's approval of the AC-UX-5 test edit pending. Status on 16 Dec 2026: he approved it on 15 Dec 2026, 17:46, and the web half is built in wave 4 (T-49; AC-UX-7, AC-NEWM-12) | `businessDate` on `MatterPageResponse` and `NextCodeResponse` (what ADR-25 foresaw); keep `GET /today` | One route and one web hook serve both screens. `MatterPageResponse` is the answer of four write routes and of every frozen fixture and stays as it is, and the 3 s rule of AC-UX-5 keeps its meaning. Cost: one small request per page view, and the frozen AC-UX-5 test must hold the business-date request pending on the new path as well (an approved test edit; the approval is pending, which is why the web half is deferred, §16). With the field instead, AC-UX-5 would have had to be retired altogether | A third screen needs the date without a response of its own |
| ADR-28 | `apps/web/src/features/lookup/queries.ts` may call `fetch` itself: the one exception to "every request goes through `packages/api-client`" | An abort option on `ApiClient.request` | The lookup is the one read that is recorded per request and typed per keystroke, so dropping an unwanted request matters there and nowhere else today. The file builds its URL with `api.url`, maps errors with `ApiError`, parses with `LookupResponse` and is covered by the frozen lookup tests. Allowing it costs nothing; the option costs a contract change, a web change and their tests | A second caller needs to abort a request: the option is then added to the client and this file uses it (TASKS.md, "Harden / later") |
| ADR-29 | Ευρετήριο is four routes under one layout (`/settings/categories`, `/settings/templates`, `/settings/users`, `/settings/audit`) with a navigation of links, not one page with `?tab=` and a tablist | One page and one card of size L; one page that imports four section modules built by four cards | Three cards with disjoint files can be built and tested in parallel and each fits a builder's turn limit; one page importing modules that other cards of the same wave create cannot be given disjoint scopes. Every section gets its own address, and links with `aria-current` are the correct pattern for separate addresses | — |
| ADR-30 | The storage driver default of §8 stands (`s3` with `S3_ENDPOINT` set) and the code follows; the production smoke run includes Garage | Change the spec to the built default, `off` | With the built default a server configured for Garage runs with uploads off and nothing says so. A wrong setup must fail at boot or work, never degrade silently | — |
| ADR-31 | T-33 is the only wave 3 owner of `packages/shared/src/**` and `packages/api-client/src/**`; T-23 no longer lists them | T-23 as the contract owner (ADR-24) | The contract work of wave 3 (codes, text rule, date function, business date, lookup step) is needed first, by six cards, and has nothing to do with the admin routes, whose schemas exist since wave 0 | — |
| ADR-32 | Person pickers show full names: the composer's owner select is aligned with the step editor. The proposed step-editor label "initials · surname" is dropped | Change the step editor to "initials · surname" (an approved edit of a frozen wave 2 test that asserts the full name would be needed) | An option that reads "ΜΘ" tells a screen-reader user nothing, and Safari's native menu reads only the option text. The full name is what the frozen test already pins | The user asks for the compact label: a change request with the test edit approved |
| ADR-33 | `Idempotency-Key` on one-click time and on entry create: a key made by the client, scoped to person and route, stored with a hash of the request and with the answer in a table of its own, inside the transaction of the write; a replay within 24 hours gets the stored answer; the header is optional (§4.2) | Recognise a repeat by its content (same author, day and text, which is what the composer's check does); a required header; keys in process memory; store no body and build the answer again from the rows | Only the client knows that two requests are one intention, and a lost answer must not bill twice. Stored in the transaction of the write, the key commits exactly if the write does. Optional, because no frozen test of waves 1 to 3 and no other client sends one. The stored answer holds an entry's note a second time for 24 hours; the foreign key to the entry removes it with the entry, the matter and the client, so erasure needs no new code | A third route needs it: its key joins the two |
| ADR-34 | `create-admin` is a one-time operator command that refuses on any database holding a practice or a person; the password comes from standard input or a file descriptor (§6) | Let the seed create an empty practice; a sign-up page for the first user; a first password in an environment variable | The seed is demo data behind `DEMO_MODE`. A first-user sign-up is an open door on a public server for as long as nobody has used it. A password in the environment ends up in compose files and process lists. A command run by the operator in the api container is the pattern `set-password` already set | Multi-tenancy: a practice is then created by a product flow |
| ADR-35 | The calendar feed serves only the canonical spelling of its path; Caddy's log filter stays as it is (§4.10) | Extend the filter's regular expression to percent-encoded letters | The edge log must never hold the token of a URL that works. An expression kept in two places of the Caddyfile would have to follow the router's decoding rules for good and can only be checked on the production stack. The rule in the handler makes "served" a subset of "redacted" by construction, and an integration test in the local gate proves it | A CDN or a second proxy with a log of its own stands in front |
| ADR-36 | A resend of an invitation that the mail server does not take answers 502 `mail.failed`; the success stays 204 without a body (§6) | 200 with `{ inviteSent }`, as the invitation answers (a change of status and response of a shipped route); keep 500 | The users screen already shows the catalogue text of a problem code with a retry, so one code and one text are the whole change. 502 says what happened: the mail server upstream did not take it | — |
| ADR-37 | Wave 4 carries one more migration, `0002`, owned by T-44, which only creates `idempotency_keys` (the case ADR-26 foresaw, here with a card of its own) | Add the table to `0001` (a shipped migration is never edited) | One owner of `apps/api/drizzle/**` per wave; a table that no code of wave 3 reads cannot break a rollback to the wave 3 images | — |
| ADR-38 | Wave 4 adds no route. The count of matters travels as `CategorySchema.matterCount`; a pre-check for the client export stays out | `GET /categories/usage`; a pre-check route for the export | The frozen permission sweep of wave 3 holds its own list of routes and fails on one it does not know. A required field on an existing answer costs a `fixture`-class repair of two frozen web fixtures and nothing else | After the release, under a change request that may edit the sweep |

**Amendments of 15 Dec 2026 at the spec touch before wave 3.** Cause: the wave 2 rulings in `.forge/DECISIONS.md` and the reviews of wave 2. The text was brought in line with built, reviewed behaviour; no acceptance row of waves 0 to 2 was renumbered, and one was reworded in one place (item 9).
1. §8, storage driver default: the rule is kept and the built default is named as a defect for T-29 (ruling 2026-12-15T06:25:49.371Z; ADR-30; AC-OPS-3).
2. §5.1 and §8: the upload gate (`UPLOAD_LIMITS`) as built.
3. §4.4: what raises the chain version; how the step editor merges a stale draft, with the builder tests that hold it.
4. §8: event delete hooks may return an after-commit callback, and `attachmentsService.deleteForClient` returns `{ count, afterCommit }` (rulings 2026-12-15T05:58:17.764Z and 2026-12-15T06:25:49.371Z). The cards T-15, T-16 and T-24 say the same.
5. §2.1: `writes.ts`, `reads.ts` and `rules.ts` beside `routes.ts`, `service.ts` and `repo.ts`. ADR-28: the lookup's own `fetch`.
6. §5, `POST /auth/change-password` is auth `user`: already corrected at the amendment of wave 2 (ruling 2026-12-14T23:38:11.650Z); checked, no further change.
7. §4.11: AC-CLIENT-1 and AC-CLIENT-6 read together.
8. §4.11, §5, §7, §16: the exception of ADR-25 is closed by ADR-27. Since item 11 only the API half of ADR-27 is in wave 3.
9. AC-UX-5 (wave 2), a wording change made at the fold round of this touch: "a `GET /today` that has not answered" and "`GET /today` answers" now read "a business-date request that has not answered" and "the business-date request answers". The id, the bound of 3 s and every observable outcome are unchanged, and the wording holds for `GET /today`, which serves the request in v1. The edit of its frozen test (`apps/web/test/ac/step-editing.test.tsx`: the stub holding the request pending on `/today` and on `/business-date`, the title wording and one assertion message, under `build.allowedTestEdits`) was planned with it, on the user's approval. That approval is pending, so the test is unchanged and passes against `GET /today` (item 11; §16).
10. §12.4: CI mode is `github`, not off. §11.4 gains item 12, the operator's `deploy/smoke-local.sh` run.
11. Deferral of 15 Dec 2026, approval pending (the fallback of TASKS.md, wave 3 preparation, item 3, applied by a ruling so that wave 3 is not blocked): AC-UX-7 and AC-NEWM-12 move to "Deferred by ruling" with their ids and text, T-41 loses the hook change, and the matter page and Νέος φάκελος keep reading the business date from `GET /today` in v1. Changed with it: §1 (counts), §4.11, §5.4, §7, §12.3, §12.4, ADR-25, ADR-27, items 8 and 9, §16. The user has not refused: the change returns as a small web-only one once he approves the AC-UX-5 test edit.

**Amendments of 16 Dec 2026 at the spec touch after wave 3 (wave 4).** Cause: the user's decision of 15 Dec 2026, 17:46 Europe/Athens, «Προχώρησε με τις συστάσεις σου» (ruling 2026-12-15T15:46:15.571Z), and the rulings recorded during wave 3 (`.forge/DECISIONS.md`, every line that names wave 4, harden or a deferral). No acceptance row of waves 0 to 3 is renumbered or reworded. Item 2 supersedes amendment 11 above and the status sentences of amendments 8 and 9.
1. **Idempotency-Key** for one-click time and entry create: §4.2, §4.6, §3 (table and migration `0002`), §3.2, §2.3, §2.5, §5 (two rows), §5.2, §5.5, §7, §12.3, ADR-33, ADR-37. AC-IDEM-1 to AC-IDEM-6, AC-DATA-4, AC-CONTRACT-7, AC-TIME-7, AC-TL-14.
2. **Business-date hook.** AC-UX-7 and AC-NEWM-12 return from "Deferred by ruling" with their ids and text, in wave 4: §1, §4.11, §7, §12.3, §16, ADR-27. **The approved edit of the frozen wave 2 test of AC-UX-5**, `apps/web/test/ac/step-editing.test.tsx`, made by the test-engineer in the tests-first pass of wave 4 under `build.allowedTestEdits` with the user's words above, has exactly three parts and changes no expected value, no other assertion and no test count: (a) in the title of the test, "with no answer from GET /today" becomes "with no answer to the business-date request"; (b) the `server.use(…)` call of that test keeps its handler for `${API}/today` and gains a second one, an `http.get` handler for the path `/business-date` of the same API origin, which stays pending on the same `answering` flag and then answers `{ businessDate }` with the `date` of the `todayResponse(api.state, "office", "MT")` that the first handler sends; (c) the message of one assertion, "the matter page shows its data while GET /today is pending", becomes "the matter page shows its data while the business-date request is pending". With it the test passes before and after T-49: before, the page waits for `/today`; after, for `/business-date`.
3. **First administrator:** §6, §7, §11.4 (item 11), §12.2, §12.3, ADR-34. AC-OPS-8, AC-OPS-9, AC-OPS-10.
4. **People:** a removed person stays removed, and the last-admin guard counts only admins whose login has a password (item 11, e): §6.1, §11.2, §5 (one row), §5.5. AC-ADMIN-15, AC-ADMIN-16.
5. **Mail:** a failed resend answers 502 `mail.failed`; the SMTP client has time limits: §6, §5 (one row), §5.5, §12.3, ADR-36. AC-ADMIN-17, AC-ADMIN-18, AC-MAIL-2.
6. **§7, as built:** a deactivation of a user with a calendar feed writes two audit rows (ruling 2026-12-15T17:34:56.807Z). No criterion: the behaviour exists.
7. **`MAX_BODY_SIZE`:** §8 and §17 name the variable and the boot check that T-29 built (ruling 2026-12-15T23:11:13.277Z).
8. **Calendar feed:** only the canonical path is served: §4.10, §12.3, ADR-35. AC-ICAL-8, AC-ICAL-9.
9. **Three misses against the selected design or this spec,** each with a criterion: the count of matters on Κατηγορίες (§5.5, §13, ADR-38; AC-ADMIN-19, AC-ADMIN-20); the calendar view in the address, which §5.0 has listed since G3 (AC-CAL-7); and the payment dialog, which after a refusal offered a retry that could only fail without a word, against the rule that a failed write stays visible (AC-FIN-11).
10. **Weighed and left out of wave 4:** §16, "Decided at the spec touch before wave 4". §13 gains the exclusion of the pen button on calendar rows.
11. **Panel fold of 16 Dec 2026** (spec panel on wave 4: 3 blocking, 2 should, 4 minor; one fold round, a recheck of the changed places only). (a) AC-ICAL-8 also asserts that no api log line holds the token of a refused spelling and that refused spellings spend the unknown-token budget of the IP while the canonical URL is still served (§12.3). (b) The stored answer is written in two steps of one transaction, claim and fill: `response_status`, `response_body` and `event_id` are nullable, a deferred constraint trigger keeps a row with a null answer from ever being committed, and the arguments for "two at once" and against a deadlock are stated (§3, §4.2; AC-DATA-4; T-44). (c) The retry after a failed resend is in the user's edit dialog and in the invitation dialog, where the resend button is, not on a row (§6; AC-ADMIN-18). (d) A practice without categories says so on Νέος φάκελος and on the ready screen and points an admin to Ευρετήριο › Κατηγορίες (§4.11, §13, §16; the new AC-NEWM-13; T-49, now size M). (e) The admin who is left must have a password, so a pending invitation does not count (§6.1, §12.3; AC-ADMIN-16; T-46). (f) An expired key is taken over by one conditional `update … returning`, so two repeats write once (§4.2; AC-IDEM-5). (g) A route without `idempotent` ignores the header (§4.2; AC-IDEM-3). (h) The old text of an edited note may stay in the stored answer of its create for up to 24 hours; chosen over clearing it (§15). (i) The Test cell of AC-UX-5 names the title that the approved edit gives the test.

## 15. Risks and mitigations
| Risk | Mitigation |
|---|---|
| Template content is wrong in law | Unreviewed notice on every seeded template; review is item 1 of §11.4; dates are labelled as proposals |
| Design not seen by the user, and the build no longer waits for his answer | Wave 1 is exactly the screens he needs to judge; the check is still held after wave 1 and his words are recorded; accepted by ruling 2026-12-14T18:12:24.692Z: a late objection reworks the UI of waves 1 and 2 |
| No agreement on IP or running cost while about 40 M tokens are spent | Accepted by the user's decision (ruling 2026-12-14T18:12:24.692Z). The commercial and IP checkpoint is due before wave 2 starts (ruling 2026-12-14T18:08:23.996Z); only the user can hold that conversation with Maria |
| Cost: 58.0 M tokens by the card values (50.6 M before wave 4) against a 15 M fallback and the 56 M that `phases.build` holds | The user's words authorise the raises; each raise is reported to him with the amount and the reason |
| Real data entered into the demo | `DEMO_MODE` notice on every page; §11.4 checklist; `.example` mail domains in the seed |
| A calendar-feed URL leaks | Token stored as a hash, shown once, revocable at once, rate-limited, every fetch audited, kept out of logs; content limited to titles and codes; warning in the panel |
| The demo database is lost | Accepted by ruling 2026-12-14T18:08:23.947Z: re-seed. The restore drill is required before real data |
| Better Auth API differs from what this spec names | T-6 verifies against current docs first; the allow-list is by exact path; T-6 owns the only wave 1 migration slot if the auth tables need a correction |
| `/` or ⌘K behaves differently on a Greek Mac keyboard | Two independent triggers plus a button; the criteria simulate the Greek layout; one manual check on a Mac during the direction check |
| Audit volume, now including feed fetches (up to 60 an hour per feed) | Indexed; 24-month purge; the viewer filters by action |
| Two domains must be same-site | Stated in §2.2 and in the deploy notes |
| An answer stored under an Idempotency-Key holds the note of an entry a second time | 24 hours at most; removed with the entry, the matter or the client by foreign key; never logged; the same backup and access rules as every table |
| The old text of an edited note stays in the stored answer of the request that created the entry | For 24 hours at most, and only its author can get it back, by repeating the create with the key that his own browser made; it goes with the entry if the entry is deleted. Accepted, and chosen over clearing the stored answer on an edit: a cleared answer could not be replayed, and a late repeat would then write the entry a second time |
| `create-admin` is run against the wrong database | It refuses on any database that holds a practice or a person, so it can create and never overwrite |
| A fresh practice made by `create-admin` starts without categories and templates | Stated in §6 and in the deploy notes; the administrator can add both in Ευρετήριο. Whether a fresh practice should start with the reference taxonomy is an open item for the user (§16) |

## 16. Assumptions and exclusions
**Assumptions**
1. The demo runs on a VPS with two subdomains of one domain and the `storage` compose profile enabled.
2. SMTP may be absent on the demo; invitations then create users without mail and the operator sets passwords with the CLI.
3. Opening date of a new matter is the day it is created.
4. A step owner is always a user with login; external associates can author events and be listed on a matter, not own steps.
5. VAT on recorded invoices defaults to 24 % and is stored per invoice.
6. The user who logs an event may name another person as its author; the audit log keeps who entered it.
7. A user subscribes a feed on a few devices (Mac, phone); each polls no more often than every 5 minutes, which is 24 fetches per hour for two devices against a limit of 60.

**Deferred by a ruling still in force:** the backup restore drill with RPO 24 h and RTO 2 h (AC-OPS-2, ruling 2026-12-14T18:08:23.947Z); required before real client data. Nothing else is deferred: the move of the business-date hook (AC-UX-7, AC-NEWM-12), deferred on 15 Dec 2026, is built in wave 4.

**Open items recorded on 15 Dec 2026 (not specified, not scheduled; no card carries them)**
- **Idempotency-Key for one-click time and for creating an entry: decided and built in wave 4.** The user brought it into v1 on 15 Dec 2026, 17:46 (ruling 2026-12-15T15:46:15.571Z). Rules: §4.2 and §4.6. A retry is still never automatic.
- **What is deliberately not in v1** is listed in one place: TASKS.md, "Harden / later".
- **Node 24 on the build machine (a precondition of wave 3).** CI and both images run Node 24; the build machine ran 22.23.5 at the spec touch and `.npmrc` sets `engine-strict=true`, so the `engines` `>=24` of T-29 would stop every `pnpm` command there. The orchestrator moves the build machine to Node 24 before the tests-first pass of wave 3 (TASKS.md, preparation, item 4). If the machine cannot be moved, AC-OPS-4 is deferred by a ruling before the wave starts and `.nvmrc` and the `engines` change leave T-29's outputs.
- **Removing a staff user has an API and no screen: decided, no screen in v1.** `DELETE /users/:personId` (T-24, AC-ADMIN-12) is reachable only by an API call. The user's decision of 15 Dec 2026, 17:46, followed the recommendation to leave the screen out of v1. Because the route exists, its consequences are closed in wave 4 (§6.1).
- **Harden items from `.forge/DECISIONS.md`:** (1) `dev.test.ts` and `scaffold.test.ts` kill remembered process ids by number alone (ruling 2026-12-14T22:32:39.812Z); (2) pickers that call `GET /people` add rows to the access log (ruling 2026-12-14T23:41:19.804Z). The third harden item, one shared people-query module (ruling 2026-12-15T00:18:55.132Z), is no longer open: T-32 builds it.
- **Seeded chain lengths (decided on 15 Dec 2026, not open).** The seed holds only part of four chains: Φ-2026/057 (steps 3 and 4 of 4), Φ-2026/064 (steps 2 to 4 of 4), Φ-2026/049 (steps 3 and 4 of 5) and Φ-2026/038 (step 4 of 5). The seed is **not** extended (orchestrator decision under the user's standing delegation, reported to the user), so AC-SEED-1 keeps its counts. The chains read by the rule of §4.11: Φ-2026/057 and Φ-2026/064 "από 4", as in the prototype; Φ-2026/049 and Φ-2026/038 "από 4", where the prototype shows "από 5".
- **Matter page business date: built in wave 4.** The API half of ADR-27 was built in wave 3 (T-33, T-35; AC-CONTRACT-4, AC-DATE-1). The web half was deferred on 15 Dec 2026 because it needs an edit of the frozen wave 2 test of AC-UX-5 and the user's approval had not come. He gave it the same day at 17:46, after the tests-first set of wave 3 was frozen, so T-49 of wave 4 moves the hook and AC-UX-7 and AC-NEWM-12 return with their ids and text. The exact edit of the test is in §14, amendments of 16 Dec 2026, item 2. The false `today` rows that the two screens wrote in waves 2 and 3 stay in the access log of a database that ran them (§7); a fresh database before real data (§11.4, item 11) has none.
- **Ready screen, panel 3.** The prototype's lines for timeline entries, open steps and users are not built (§4.11); they were not in the approval of 15 Dec 2026.

**Decided at the spec touch before wave 4 (16 Dec 2026): what was weighed and left out.** The test was the same for each: if the selected design, this spec or an acceptance row already asks for it, it is a miss and belongs in wave 4; otherwise it is a change request after the release. All of them are listed in TASKS.md, "Harden / later".
- **Logging from a calendar row (the pen button of Σήμερα): out.** The prototype draws the button on the agenda rows only because they reuse the row of Σήμερα, and it does nothing there; the design notes claim +15′ and +30′ for those rows; no criterion asks for it (§13). First change request after the release. SCREENS.md words the way into S-WEB-4 as "the pen button on any step row", so the user may read it as promised: reported to him.
- **Client export as a streamed download with a pre-check: out.** The export is one ZIP held in the browser's memory, which works up to about 500 MB on a desktop browser (ruling 2026-12-15T23:21:55.002Z). AC-GDPR-8 asks for a download and has it; the demo holds 10 small files. A streamed download needs a way to ask first without spending one of the 5 exports an hour, and wave 4 adds no route (ADR-38). To be closed before real client data, with §11.4.
- **A version on the template save: out.** `PUT /templates/:templateId` is last write wins. Only admins save templates, the office has one or two, and neither the design nor a criterion asks for a conflict answer; the frozen wave 3 tests send the request without a version. Change request if a second admin ever edits templates.
- **Web polish left for the batch before the release** (none is asked for by a criterion or shown by the prototype): on the calendar, two error notices at once in the week view and the earlier month not kept visible after a failed move; in the entry form, the width of the owner select, the wording after a lost answer if a colleague deleted the entry, the "not stored" text, and focus after the last file is removed; in the client data controls, the outcome after a lost answer to a deletion, the export button during a deletion, and "done" announced twice; in forced colours, the focus ring of the register's letter and the fill of the step circles; at 390 px, a cue for the earlier months of the ledger and the first settings tab near the strip's border; and a Safari and VoiceOver pass over the tables with explicit roles.
- **Open for the user: the taxonomy of a fresh practice.** `create-admin` makes a practice without categories and templates, while the demo starts with 13 and 9. Whether a real office should start with the reference taxonomy (unreviewed, as in the demo) is a product decision of the user and is open; it would be an option of the command. Until he decides, `create-admin` makes no category and no template, and Νέος φάκελος and the ready screen say so and point an admin to Ευρετήριο › Κατηγορίες (§4.11; AC-NEWM-13).

**Exclusions (v1)**
Fixed decision 7 except the iCal feed (AI, recording, court diary, KYC, client portal, dark theme, Dropbox API sync, mailbox integration); multi-tenancy and sign-up; issuing, numbering or sending invoices; invoices per matter; editing event kinds; timeline full-text search; Greek public holidays and working-day offsets in templates; notifications and reminders by email; deleting a single matter (only whole-client deletion); malware scanning; encryption at rest inside the application (a hosting precondition, §11.4); English UI; per-user visibility rules; drag-and-drop reordering; calendar feeds per matter or per office, and two-way calendar sync.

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
| `MAX_BODY_SIZE` | caddy, api | Request body limit at the edge, default `25MB` (decimal megabytes). The api reads it for one check: it refuses to boot if `UPLOAD_MAX_BYTES` plus 64 KiB does not fit into it (§8). Unset without a proxy (development, tests) |
| `AUDIT_RETENTION_MONTHS` | api | default 24 |
| `DEMO_MODE`, `SEED_USER_PASSWORD` | api | demo notice, seed |
| `FIXED_NOW` | api | tests only; refused in production |
| `NEXT_PUBLIC_API_URL` (build time), `API_INTERNAL_URL`, `APP_VERSION` | web | API origin |
| `WEB_PORT` | web (development only) | port of `pnpm dev`, default 3000; the api uses `PORT`, default 8080 |
