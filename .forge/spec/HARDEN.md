# HARDEN — triage of every open item before Gate G4 (v0.1.0, demonstration release)

> Written on 16 Dec 2026 after wave 4 closed (CI green on `926402e`, main at `dd8a163`). Sources: every ruling and boundary in `.forge/DECISIONS.md` that says deferred, harden, before release or before real data (waves 0 to 4); TASKS.md, "Harden / later"; SPEC §11.4 and §15. Each item was checked against the code on main; items that a later card or integration fix already closed are listed at the end and have no id.
> It supersedes the table "Harden / later" of TASKS.md as the list to work from.
> **Status on 16 Dec 2026 before G4 (main at `4bde760`):** 9 of the 10 A items are done (H-1 as HARDEN-WEB-1, H-2 and H-3 as HARDEN-OPS-1, H-5 to H-10 as the spec amendments of 16 Dec 2026 before G4); H-4 is not done and stays a to-do of the user. The release security review ended with 12 findings: 6 fixed (5 in HARDEN-SEC-1, SEC-12 in HARDEN-SEC-2) and 6 open, all low (§6). Its rulings added H-64 to H-73.

## From demo to real client data: the scope of the next phase

v0.1.0 is a demonstration release on fictional data. Everything below is triage B: recorded, not built. Sizes are rough and use the change-request sizes of `.forge/budget.json` (S about 0.6 M tokens, M about 2.5 M, L about 8 M); for work by people the size is the build part only.

| Group | Items | What it is | Rough size |
|---|---|---|---|
| **The 12 items of SPEC §11.4** | H-11 to H-19 (9 rows) | Mostly not software: a lawyer reviews the 9 templates; the commercial and IP agreement with Maria; the data-processing agreement and subprocessors; an EU host with disk encryption; an EU mail provider; DPIA screening and the bar association; the decision on malware scanning and an external review against ASVS level 1; the accountant on myDATA; the name check; the decision on the iCal feed. The build part: encrypted off-host backups with one passed restore drill (AC-OPS-2), a fresh database with `create-admin`, one operator run of the production smoke script | **M** for the build part; the rest is elapsed time and other people, and it sets the date |
| **Engineering** | H-20 to H-34, H-65, H-66, H-72, H-73 (19 rows) | Two larger pieces: the client export as a streamed download (H-23) and tests on a practice of realistic size (H-27). Sixteen small ones: the starting taxonomy (the user's decision first, H-20), the key of a one-click time across a reload (H-21), one retry on a deadlock (H-22), a sweeper for orphaned files (H-24), failed-job text (H-25), a request timeout (H-26), cached data after sign-out (H-28), the licence report (H-29), people-list rows in the access log (H-30), mail errors told apart (H-31), the CORS header list (H-32), `create-admin` hardening (H-33), Dependabot back on (H-34), auth limits measured on the real server (H-65), a rate limit at the edge (H-66), backup retention against erasure (H-72), IPv6 end to end on the server (H-73, which needs the real server) | **L**, as two change requests (one M for H-23 and H-27, one M for the rest) |
| **Security, the open low findings** | H-68 to H-71 (SEC-6 to SEC-9); SEC-10 and SEC-11 are H-66 above and H-67 | Configuration, no product code: GitHub Actions pinned to commit ids; the Garage admin port; read-only containers; three moderate advisories in the dependency graph | **S** |

Not in this scope: the 31 C items (change requests after the release, or dropped), and H-4, the one A item left.

**Triage.**
- **A** = fix before the v0.1.0 demo release: a false statement shown to the user, a correctness or safety risk that a demo can reach, or cheap and clearly beneficial.
- **B** = before real client data: belongs to the pre-production work of SPEC §11.4. Recorded, not built now.
- **C** = change request after the release, or dropped (the row says which).

A was applied strictly. The demo runs on fictional data with a handful of invited users; an item that matters only with real data, real billing or a hostile network is B, and polish that no criterion and no prototype screen asks for is C.

## 1. Open items

| ID | Item | Source | Area | Triage |
|---|---|---|---|---|
| H-1 | The notice after a one-click time whose answer was lost says "Η «Δοκιμή ξανά» δεν θα τα μετρήσει δύο φορές". In a tab left open for more than 24 hours the key has expired and the retry writes a second time, so the sentence is false there. Fix: once `IDEMPOTENCY_TTL_HOURS` have passed since the failed attempt (elapsed time, not a business date) the notice uses a second text without the claim; add the missing builder test for a retry that fails again and stays "lost" | ruling 2026-12-16T09:09:40.681Z | web | A · **done** (HARDEN-WEB-1, ruling 2026-12-16T10:30:20.565Z): after 24 hours minus a margin of 10 minutes from the press the notice offers no retry and makes no promise |
| H-2 | `docs/deploy.md` describes exit code 64 of `create-admin` as "an unknown or missing option, or a password on the command line"; the command also answers 64 for any positional value. One phrase | ruling 2026-12-16T07:15:40.817Z | ops-docs | A · **done** (HARDEN-OPS-1, ruling 2026-12-16T10:16:53.192Z) |
| H-3 | The root `.env.example` does not name `MAX_BODY_SIZE`, while SPEC §17 says every variable is listed there. Add one commented line with the default `25MB` and "set only behind a proxy" (commented, so that `pnpm dev` from a copied file is unchanged) | ruling 2026-12-16T07:15:40.817Z | ops-docs | A · **done** (HARDEN-OPS-1) |
| H-4 | Three things no browser check has seen, on the engine every user has (WebKit), at 390 px and 1440 px: Οικονομικά without data at 390 px; the owner select of the composer (fixed 12rem with ellipsis); the tables that are stacked with explicit roles (invoices ledger, users, external associates). A check by the design-director with captures, not a build: a finding that hides a control or data is fixed in the web batch, anything else joins H-36 to H-41 | rulings 2026-12-16T08:54:38.288Z, 2026-12-15T18:25:15.675Z, 2026-12-16T01:26:57.544Z | web | A · **not done**: WebKit is not installed on the build machine (ruling 2026-12-16T10:30:20.565Z). The e2e run in CI covers WebKit for the acceptance specs; a look at these three places in real Safari is the user's to-do before he shows the demo |
| H-5 | SPEC §4.2 says "No deadlock is possible". Untrue for one case: a keyed write that takes over a key older than 24 hours can lose a deadlock (40P01, answered 500, nothing written) while the client or matter of that key's old entry is being purged. Spec touch (§3 below); the code fix is H-22 | boundary 2026-12-16T07:04:12.439Z | spec | A · **done** (SPEC §4.2, §15) |
| H-6 | SPEC §4.2 says that a click whose answer was lost "is counted once". True only for the retry of the same attempt, in the same tab, within 24 hours; after a reload, in a second tab, after the 24 hours or on a fresh press it can be recorded twice. Spec touch; the product decision behind it is H-21 | boundary 2026-12-16T06:42:18.328Z | spec | A · **done** (SPEC §4.2, §15) |
| H-7 | SPEC §11.2 lists what the client export holds and §3 marks `idempotency_keys` as privileged content; the export leaves the stored answers out. To confirm in the spec: they are transient copies (24 hours at most) of an entry whose note the export already carries, and they are deleted with the client. Spec touch, no code | ruling 2026-12-16T07:04:12.511Z | spec | A · **done** (SPEC §3, §11.2) |
| H-8 | SPEC §6 says the SMTP time limits are `MAIL_TIMEOUTS` in `modules/mail/mailer.ts`, "code constants". As built there are two sources: `config/env.ts` (`withSmtpTimeouts`) appends the limits, and a DNS limit of 10 s, to `SMTP_URL`, and those win. Spec touch now; one source in code is H-58 | ruling 2026-12-16T06:55:53.391Z | spec | A · **done** (SPEC §6) |
| H-9 | Stale statements in SPEC §1, §12.4 and §15: `phases.build` holds 62 M since 16 Dec 2026, not 56 M; "the user has not seen the design" (§1 top risk 2, §15 row 2) is no longer true since his confirmation of 15 Dec 2026; §6 words exit code 64 as `docs/deploy.md` did (H-2) | rulings 2026-12-16T04:59:20.814Z, 2026-12-15T04:34:37.631Z | spec | A · **done** (SPEC §1, §6, §15) |
| H-10 | TASKS.md: "Harden / later" should point to this file, and the review focus of T-47 says that `/ICAL/` and doubled or trailing slashes get the 404 of an unknown token; as built they get the app-wide 404 and do not spend the IP's budget, which is what SPEC §4.10 says ("every other spelling that the router would decode") | ruling 2026-12-16T07:15:40.817Z | spec | A · **done** (TASKS.md, cards.json) |
| H-11 | §11.4 item 1: a lawyer reviews the 9 templates (step order, "Πώς" notes, deadlines) and marks them reviewed | SPEC §11.4, §15 | ops-docs | B |
| H-12 | §11.4 item 2: commercial agreement and IP ownership settled with Maria (was due before wave 2; the user's own conversation) | SPEC §11.4; ruling 2026-12-14T18:08:23.996Z | ops-docs | B |
| H-13 | §11.4 item 3: data-processing agreement signed, subprocessor list fixed | SPEC §11.4 | ops-docs | B |
| H-14 | §11.4 item 4: EU-owned host, disk encryption at rest, encrypted off-host backups, and one passed restore drill with RPO 24 h and RTO 2 h (AC-OPS-2, the one deferred criterion) | SPEC §11.4; ruling 2026-12-14T18:08:23.947Z | ops-docs | B |
| H-15 | §11.4 items 5 and 6: EU mail provider for `SMTP_URL`; DPIA screening and the question to the bar association about cloud storage of client files | SPEC §11.4 | ops-docs | B |
| H-16 | §11.4 item 7: decision on malware scanning of uploads; external security review against OWASP ASVS level 1 | SPEC §11.4 | ops-docs | B |
| H-17 | §11.4 items 8 and 9: the accountant confirms that recording invoices sits outside myDATA; name and trademark check (Nomodesk is rated risky) | SPEC §11.4 | ops-docs | B |
| H-18 | §11.4 item 10: decision on the iCal feed with real data (step titles leave the server to every device that holds a URL, and to Apple through iCloud) | SPEC §11.4, §4.10 | ops-docs | B |
| H-19 | §11.4 items 11 and 12: `DEMO_MODE=false` and a fresh database with `create-admin` (a database that ran waves 2 and 3 holds false `today` rows in its access log); one run of `deploy/smoke-local.sh` by the operator on the release commit, which is also the only proof of the S3 driver against Garage outside CI | SPEC §11.4, §16 | ops-docs | B |
| H-20 | Starting taxonomy of a real office: `create-admin` makes no category and no template. The user decides whether a practice starts with the reference taxonomy (an option of the command) | SPEC §16; ruling 2026-12-16T05:10:38.368Z | api | B |
| H-21 | One-click time can still be recorded twice after a lost answer if the retry cannot carry the same key (reload, second tab, after 24 hours, a fresh press). Decide before real billing whether the key should survive a reload | boundary 2026-12-16T06:42:18.328Z | web | B |
| H-22 | Retry the keyed transaction once on 40P01 or 40001, so that the takeover of an expired key cannot answer 500 during a client purge | boundary 2026-12-16T07:04:12.439Z | api | B |
| H-23 | Client export as a streamed download with a pre-check that does not spend one of the 5 exports an hour; today the ZIP is held in the browser's memory (about 500 MB on a desktop browser) | ruling 2026-12-15T23:21:55.002Z | api, web | B |
| H-24 | Sweeper for stored objects without a row (a failed removal after COMMIT leaves one; reported by attachment id only) | rulings 2026-12-15T05:58:17.764Z, 2026-12-15T06:25:49.371Z | api | B |
| H-25 | pg-boss keeps the error text of a failed job in its own tables, outside the log allow-list | ruling 2026-12-15T07:17:27.726Z | api | B |
| H-26 | Request timeout in `app.ts` (uploads have their own deadlines; other requests have none) | TASKS "Harden / later" | api | B |
| H-27 | Volume and performance tests on a practice of realistic size (AC-NFR-1 measures the seed only) | TASKS "Harden / later" | tests | B |
| H-28 | Clear cached data in the browser once the session has expired | TASKS "Harden / later" | web | B |
| H-29 | Licence check: the `licences` gate step is advisory and never fails the gate; read its output before any commercial use | TASKS "Harden / later" | ops-docs | B |
| H-30 | Pickers that call `GET /people` add `view` rows to the access log; with real data the log overstates who looked at the people list | ruling 2026-12-14T23:41:19.804Z | api, web | B |
| H-31 | `mailFailureOf` classifies by exclusion: a database outage during a resend answers 502 `mail.failed` ("the mail server did not take it") instead of 500. Mark real mail-server errors | ruling 2026-12-16T06:55:53.391Z | api | B |
| H-32 | Name `Idempotency-Key` in `allowedHeaders` of the API's CORS configuration; today the preflight passes because `@fastify/cors` reflects the requested headers (AC-IDEM-6 would catch a change) | ruling 2026-12-16T06:42:18.502Z | api | B |
| H-33 | `create-admin` before a go-live: `password-input` refuses bytes that are not UTF-8 and caps piped input; builder tests for a password of 12 characters and for sign-in with a mixed-case address; the command exercised on the production stack with `DEMO_MODE=false` (today only the deploy notes do) | ruling 2026-12-16T06:09:57.570Z | api, tests | B |
| H-34 | Dependabot is paused "until the first release": resume it right after the v0.1.0 tag (remove `open-pull-requests-limit: 0`), not before, so that its pull requests do not run CI during the release | ruling 2026-12-14T19:49:39.279Z | ops-docs | B |
| H-35 | Logging from a calendar row (the pen button of Σήμερα on the agenda rows). First change request after the release; SCREENS.md can be read as promising it and the user was told | SPEC §13, §16; ruling 2026-12-16T05:10:38.368Z | web | C (change request, first) |
| H-36 | Calendar polish: two error notices at once in the week view; the earlier month is not kept visible after a failed move to another month | ruling 2026-12-15T17:53:54.461Z | web | C (change request: web polish) |
| H-37 | Entry form polish: after a lost answer, an entry that a colleague deleted reads "could not re-read" instead of "gone"; the "not stored" text does not mention a colleague's edit; after the last file is removed focus lands on a region without a visible indicator (to be the first item of the polish request: WCAG 2.4.7) | ruling 2026-12-15T18:25:15.675Z | web | C (change request: web polish) |
| H-38 | Client data controls polish: the export button does not block a click during a deletion; "done" is announced twice; a change of role during a request skips the purge of the cached pages; thin builder tests for a user who is not admin | ruling 2026-12-15T23:21:55.002Z | web | C (change request: web polish) |
| H-39 | Forced colours: the focus ring of the register's pressed letter; the fill of the matter's step circles | ruling 2026-12-15T23:52:30.399Z | web | C (change request: web polish) |
| H-40 | 390 px: no cue that earlier months are to the left in the ledger; the ledger scrolls again on a refetch; the first settings tab sits near the strip's border | rulings 2026-12-16T01:26:57.544Z, 2026-12-16T02:04:54.399Z | web | C (change request: web polish) |
| H-41 | A VoiceOver pass in Safari over the tables with explicit roles (needs a person at a Mac) | ruling 2026-12-16T01:26:57.544Z | web | C (change request: web polish) |
| H-42 | A version on the template save (`PUT /templates/:templateId` is last write wins) | SPEC §16 | api, web | C (change request if a second admin edits templates) |
| H-43 | One business-date query for Οικονομικά and Ημερολόγιο on `apps/web/src/lib/business-date.ts` (both keep their own read and key) | TASKS "Harden / later" | web | C (change request) |
| H-44 | Full name beside the initials in "Καταγράφηκαν σήμερα" (a contract change in every read model that returns entries) | TASKS "Harden / later" | api, web | C (change request) |
| H-45 | Screen for removing a staff user. Decided by the user on 15 Dec 2026: not in v1 | ruling 2026-12-15T15:46:15.571Z | web | C (change request if he asks) |
| H-46 | A dirty draft is not protected against the browser's Back button (the app router offers no hook) | boundary 2026-12-15T07:14:32.113Z | web | C (dropped: the boundary stands) |
| H-47 | Abort option on `ApiClient.request` (one caller, which has its own `fetch`, SPEC ADR-28) | TASKS "Harden / later" | api | C (dropped until a second caller) |
| H-48 | Index `payments_invoice_idx` | ruling 2026-12-15T16:55:46.865Z | api | C (dropped: no need at one office) |
| H-49 | Step editor label "initials · surname" | SPEC ADR-32 | web | C (dropped) |
| H-50 | `FST_ERR_VALIDATION` off the kept-message list of the log filter | ruling 2026-12-15T07:17:27.726Z | api | C (dropped: the message holds no client text) |
| H-51 | `seed --reset` and a failed seed leave the placeholder files of the previous seed in the store (demo servers only; costs disk space) | ruling 2026-12-15T06:25:49.371Z | api | C (change request with H-24) |
| H-52 | Acceptance rows for the upload gate (`UPLOAD_LIMITS`); needs tests added under an approved test edit | SPEC §5.1 | tests | C (change request) |
| H-53 | Tighten AC-NAV-4 to assert the visible width of the office name; an assertion change that waits for the user's words | ruling 2026-12-15T12:12:05.974Z | tests | C (change request, needs his approval) |
| H-54 | `dev.test.ts` and `scaffold.test.ts` kill remembered process ids by number alone | ruling 2026-12-14T22:32:39.812Z | tests | C (change request) |
| H-55 | AC-FILE-9 failed once on CI and was not reproduced (30 of 30 under load); if it fails again, capture the code frame and reopen | ruling 2026-12-15T13:14:56.363Z | tests | C (watch; no work unless it recurs) |
| H-56 | Missing builder tests from wave 4: the discard path that drops the composer's key; a retry answered `idempotency.key-invalid` | ruling 2026-12-16T06:42:18.502Z | tests | C (change request) |
| H-57 | A quick-time retry answered `idempotency.key-reused` or `key-invalid` shows the generic notice; `MAX_CLAIM_ROUNDS` exhausted answers a plain 500. Both unreachable in practice | rulings 2026-12-16T06:42:18.502Z, 2026-12-16T07:04:12.511Z | web, api | C (dropped) |
| H-58 | Mail cleanup: one source for the SMTP limits (H-8); the comment "35 s at most" overstates (idle timer, no overall deadline); an unsent invite link stays stored until the next resend voids it; "removed" is wider in the people module than in privacy (only hand-written rows could match) | ruling 2026-12-16T06:55:53.391Z | api | C (change request) |
| H-59 | `idempotency_keys`: its CHECK constraints fix the two route keys and the statuses 200 and 201, so a third idempotent route or a 202 needs a migration; keyed answers come from the jsonb read-back, so their key order differs from an unkeyed answer | ruling 2026-12-16T07:04:12.511Z | api | C (dropped: noted for the next route) |
| H-60 | `create-admin` writes its audit row beside the recorder; a closed `source` value in the audit meta allow-list would let it use `PgAuditRecorder.record` | ruling 2026-12-16T06:09:57.570Z | api | C (change request) |
| H-61 | Smoke script: the cleanup trap leaves the token temp file on Ctrl-C (throwaway stack); the `%69cal` check accepts any 404 instead of the api's problem body; the target-path expression exists twice (`ical/canonical.ts`, `framework-errors.ts`) | ruling 2026-12-16T07:15:40.817Z | ops-docs, api | C (change request) |
| H-62 | Stale comment in `apps/web/src/features/settings/users/ResendInvite.tsx` ("a mail failure answers 500 and shows the generic text"); it answers 502 `mail.failed` with its own text since wave 4 | found at this triage | web | C (fix with the next change to that file) |
| H-63 | Ctrl+C of `pnpm dev` on Windows: a note in the README; the user's own todo | wave 0 | ops-docs | C (dropped: development only) |
| H-64 | Acceptance rows for the limits against abuse of the auth routes and for the hash gate (30 failed sign-ins per 15 minutes and address, 10 reset requests and 20 reset confirms per hour and address, 4 hashes running, 32 waiting, 5 s): added after the last tests-first set and held by builder tests only (SPEC §5.1) | ruling 2026-12-16T10:54:25.328Z | tests | C (change request, with H-52) |
| H-65 | The auth limits are code constants because every environment variable must also be passed by the compose file (AC-OPS-1); make them configurable, and set the hash gate from a measurement of Argon2id on the production server, which nobody has taken | ruling 2026-12-16T10:54:25.328Z | api, ops-docs | B |
| H-66 | A rate limit in front of the app (Caddy or a protection service): an attacker with about 36 addresses can keep the hash gate full, and every new sign-in then answers 429 while it lasts | boundary 2026-12-16T10:54:25.201Z; security review SEC-10 (open until the user accepts the risk or it is closed) | ops-docs | B |
| H-67 | After a change or reset of a password an older reset link can overwrite the new password within a window of milliseconds; the reset then ends every session, so the owner notices | boundary 2026-12-16T10:54:25.267Z; security review SEC-11 (open: only the user can accept the risk) | api | C (dropped once the user accepts the boundary; otherwise a change request that locks the login before the password is changed) |
| H-68 | SEC-6: GitHub Actions are pinned to major tags in the jobs that hold `packages: write` and the server's SSH key; pin each to a commit id and let Dependabot update them (H-34) | security review, SEC-6 | ops-docs | B |
| H-69 | SEC-7: the admin API of Garage listens on the compose network and nothing refuses the placeholder token; drop the section, bind it to the container itself, or refuse the placeholder in `storage-init.sh` | security review, SEC-7 | ops-docs | B |
| H-70 | SEC-8: the api and web containers have a writable root file system; `read_only: true` with a tmpfs for `/tmp` | security review, SEC-8 | ops-docs | B |
| H-71 | SEC-9: three moderate advisories in `pnpm audit --prod` (esbuild through drizzle-kit, minimatch twice through archiver), none reachable today; an override for minimatch and drizzle-kit out of the production graph | security review, SEC-9 | ops-docs | B |
| H-72 | The rest of SEC-3: say how long a deleted client stays in the off-host backup copies, and put that period into the data-processing agreement and the privacy page (`docs/dpa-template.md` has the placeholder) | security review, SEC-3 | ops-docs | B |
| H-73 | IPv6 end to end on the VPS: v0.1.0 publishes A records only, because the compose network is IPv4 only and every IPv6 client would reach the api as one address. Before an AAAA record and before real client data: a compose network with IPv6 enabled (no userland proxy), and proof on the real server that Caddy and the api see each client's own address; until then `deploy.sh` warns on an AAAA record | ruling 2026-12-16T11:20:41.493Z; security review SEC-12 | ops-docs | B |

**Counts on 16 Dec 2026 before G4:** 73 items: 10 A (9 done, 1 not done: H-4), 32 B, 31 C. At the triage (commit `1567145`) there were 63: 10 A, 24 B, 29 C; H-64 to H-73 came from the security review, its two boundaries and HARDEN-SEC-2.

## 2. A items in integration batches

**Status on 16 Dec 2026 before G4:** both batches are merged, the web batch as HARDEN-WEB-1 (H-1) and the ops/docs batch as HARDEN-OPS-1 (H-2, H-3); H-4 was not done (no WebKit on the build machine). The text below is the plan as it was triaged.

Three batches at most were allowed; two are needed. **There is no api batch:** no open api item is a false statement to the user or a risk that a demo reaches (H-22, H-31 and H-32 need a client purge at the same moment, a database outage, or a change of a library default).

| Batch | Items | Files it touches | One line |
|---|---|---|---|
| **web** | H-1, H-4 | `apps/web/src/features/today/StepRow.tsx`, `apps/web/src/features/today/failures.ts` (the time of the failed attempt), `apps/web/src/features/today/StepRow.test.ts` or a new builder test beside it, `apps/web/messages/el/today.json` (one new key; `outcomeUnknown` stays as it is). H-4 touches no file unless the check finds a hidden control or hidden data, and then only under `apps/web/src/features/finance/**`, `features/composer/**` or `features/settings/users/**` | The lost-answer notice stops promising "not counted twice" once the key has expired; one WebKit pass over three places nobody has looked at |
| **ops/docs** | H-2, H-3 | `docs/deploy.md` (one phrase in the first-deploy section), `.env.example` (one commented line) | The exit-code text matches the command; the root example file names the one variable it lacked |

The two batches share no file. Spec touches H-5 to H-10 are the architect's, in `.forge/spec/**` only, and can be made while the batches run.

## 3. Spec touches (sentences that were untrue or stale) — made on 16 Dec 2026 before G4

All made: SPEC §14, "Amendments of 16 Dec 2026 before Gate G4". The table is kept as the record of what was wrong. Each keeps `spec check` at 99: none adds or changes an acceptance row, a card or an NFR row.

| ID | Where | What it says | What is true |
|---|---|---|---|
| H-5 | SPEC §4.2, "Two at once" | "No deadlock is possible" | True for two requests with the same fresh key. A request that takes over a key older than 24 hours updates a row that a client or matter purge may be deleting; one of the two can lose a deadlock (40P01). The keyed write then answers 500 with nothing written, the purge retries and completes, and a repeat of the write succeeds or answers 404. Add the carve-out and name H-22 |
| H-6 | SPEC §4.2, "What the web sends" | a click whose answer was lost "is counted once" | Once for the retry of that attempt in that tab within 24 hours. The key lives in memory: after a reload, in a second tab, after 24 hours or on a fresh press the click is a new write. The row shows the server's total after every attempt |
| H-7 | SPEC §11.2 (access and portability), §3 (PII of `idempotency_keys`) | the export holds the client's events, and the stored answers are privileged content | State that the export does not hold the stored answers: they are copies, kept 24 hours at most, of entries whose note is in `client.json`, and the client deletion removes them by foreign key |
| H-8 | SPEC §6, "Mail that fails, mail that hangs" | the limits are `MAIL_TIMEOUTS` in `mailer.ts`, code constants | Also `config/env.ts` appends 10 s, 10 s, 15 s and a DNS limit of 10 s to `SMTP_URL`, and those values win over `MAIL_TIMEOUTS`. Same numbers today; two places |
| H-9 | SPEC §1 (token budget; top risk 2), §12.4 (wave 4), §15 (rows 2 and 4), §6 (exit codes) | `phases.build` holds 56 M; the user has not seen the design; 64 is "an unknown or missing option, or a password on the command line" | 62 M since 16 Dec 2026; he confirmed the direction on 15 Dec 2026 and approved the wave 4 wording on 16 Dec 2026; 64 is also the answer to any positional value |
| H-10 | TASKS.md, "Harden / later"; T-47 review focus (1) | the table is the list to work from; `/ICAL/` and doubled or trailing slashes answer "the 404 of an unknown token" | This file is the list; those spellings never reach the feed route, get the app-wide 404, spend no budget and log nothing of the URL |
| — | SPEC §17, first sentence | "All are listed in `.env.example`" | Untrue for `MAX_BODY_SIZE` until H-3 lands; no spec change is needed if it does |

## 4. Frozen acceptance tests and the A items

Checked by reading the tests under `apps/*/test/ac`, `packages/*/test` and `e2e/tests`.

| Item | Frozen test that touches the same behaviour or text | Needs the user's approval? |
|---|---|---|
| H-1 | `apps/web/test/ac/today-w4.test.tsx:50` and `:57` pin the start of the notice, "Δεν ξέρουμε αν καταγράφηκαν 15′"; `:70` pins that no alert says "Δεν καταγράφηκαν". Nothing pins "δεν θα τα μετρήσει δύο φορές" | **No**, on one condition: both variants of the notice keep that start and the test's scenario (a retry within seconds) keeps the present text. A fix that rewords `outcomeUnknown` itself would need his words for lines 50 and 57 |
| H-2 | `packages/repo-checks/test/wave4-wiring.test.ts:49` to `:59` (AC-OPS-10) read the first-deploy section and "Known gaps" of `docs/deploy.md`; `packages/repo-checks/test/wave3-wiring.test.ts:204` (AC-OPS-7) reads the same file. Neither reads the exit-code sentence | No |
| H-3 | `apps/api/test/ac/scaffold-dev.int.test.ts:173` to `:180` (AC-SCAF-5) copies the root `.env.example` and boots from it; `apps/api/test/ac/security.test.ts:107` reads its `AUTH_SECRET` | No, as long as the new line is a comment: an active `MAX_BODY_SIZE` would change the environment that the scaffold test boots |
| H-4 | none (a check) | No. A fix that follows from it is judged again |

**Items that need the user's own words: none among the A items.** Outside A, two rows cannot be done without them: H-53 (an assertion of the frozen AC-NAV-4 test) and H-52 (acceptance tests added for behaviour that already exists). Both are C.

## 5. Closed since they were recorded (checked on main; no id)

- A 400 on the re-read after a client deletion counts as unknown, and the unknown state survives the dialog being closed (`features/privacy/outcome.ts`, `DeleteClientDialog.tsx`; W3-INT-4).
- The frozen `links-w3` test counts its audit row before the audited timeline read.
- Payment dialog after a refusal (T-50, W4-INT-1); calendar view in the address (T-50); matter counts on Κατηγορίες (T-43, T-50).
- SMTP time limits and the 502 for a failed resend (T-46); the last-admin guard with a password and the removed person (T-46).
- The percent-encoded feed path (T-47); `MAX_BODY_SIZE` in SPEC §17; the first administrator (T-45, T-47).
- Idempotency-Key and the business-date hook (T-43, T-44, T-48, T-49); the quick-time notice after a lost answer no longer says "not recorded" (W4-INT-3, with the user's approval of the test edit).
- The gitleaks allowlist for Idempotency-Key literals in two test files (`926402e`).
- NUL and control characters in free text (T-33); the copy of `nextSteps` in the search module (T-35); the storage driver default (T-29); one people query (T-32).

## 6. Security findings

From `.forge/security/FINDINGS.json` (release security review, 12 findings: 4 medium, 8 low; none high or critical) and the rulings of 16 Dec 2026. The status below follows the merges of HARDEN-SEC-1 (`fde2c6c`) and HARDEN-SEC-2 (`48d3263`), each with code review PASS on the recheck.

| Finding | Severity | What it was | Status |
|---|---|---|---|
| SEC-1 | medium | Sign-in had no budget per client address: cycling through emails gave unlimited password hashing | **Fixed** (HARDEN-SEC-1): 30 failed sign-ins per 15 minutes per address, 10 reset requests and 20 reset confirms per hour per address, IPv6 by /64, and at most 4 hashes running with 32 waiting for 5 s (SPEC §5.1). Left over: H-64, H-65, H-66 |
| SEC-2 | medium | The name of an upload was not reconciled with its detected type (a PDF that is also HTML downloaded as `.html`) | **Fixed** (HARDEN-SEC-1): the stored and served name gets the extension of the detected type; renamed, not refused, because AC-FILE-4 requires the upload to be accepted (SPEC §8) |
| SEC-3 | medium | Backups were copied off the host unencrypted if `AGE_RECIPIENT` was empty | **Fixed** (HARDEN-SEC-1): the off-host copy is refused with exit 3 unless `BACKUP_ALLOW_PLAINTEXT_OFFSITE=1` (SPEC §2.4, §17). Left over: H-72 |
| SEC-4 | low | A reset or change of password left the login's other reset and invitation links valid | **Fixed** (HARDEN-SEC-1): they are voided, and a reset ends every session (SPEC §6). Left over: the window of H-67 |
| SEC-5 | low | Authenticated JSON answers carried no `Cache-Control: no-store` | **Fixed** (HARDEN-SEC-1): every answer without a policy of its own is `no-store` (SPEC §5) |
| SEC-6 | low | GitHub Actions pinned to major tags in jobs with `packages: write` and the SSH key | **Open**, B: H-68 |
| SEC-7 | low | Garage admin API on the compose network with a placeholder token that nothing refuses | **Open**, B: H-69 |
| SEC-8 | low | api and web containers without a read-only root file system | **Open**, B: H-70 |
| SEC-9 | low | Three moderate advisories in `pnpm audit --prod`, none reachable today | **Open**, B: H-71 |
| SEC-10 | low | Hash-gate starvation: an attacker with about 36 addresses can keep every new sign-in at 429 while the attack lasts; sessions that exist keep working | **Open**, a recorded boundary (2026-12-16T10:54:25.201Z). Left open by the reviewer because only the user can accept a risk. B: H-66 |
| SEC-11 | low | A window of milliseconds after a change of password in which an older, still valid reset link can overwrite the new password; the owner is signed out and notices | **Open**, a recorded boundary (2026-12-16T10:54:25.267Z). Left open for the same reason. H-67 |
| SEC-12 | medium | The budget per client address collapsed for clients that share an address: every IPv6 client arrives from the bridge gateway, so 30 wrong passwords from one locked all of them out | **Fixed** (HARDEN-SEC-2): no budget per client address for `TRUST_PROXY` and `PROXY_NETWORK` addresses, the limit per email and the hash gate still apply; address ranges validated at boot; A records only in v0.1.0, and `deploy.sh` warns on an AAAA record (SPEC §2.4, §5.1, §17). Left over: H-73 |

No finding of severity critical, high or medium is open. Six low findings are open: SEC-6 to SEC-9 are work before real client data, and SEC-10 and SEC-11 are the two boundaries recorded with the fixes, which wait for the user's acceptance.

