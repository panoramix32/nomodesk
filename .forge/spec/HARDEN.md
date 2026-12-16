# HARDEN — triage of every open item before Gate G4 (v0.1.0, demonstration release)

> Written on 16 Dec 2026 after wave 4 closed (CI green on `926402e`, main at `dd8a163`). Sources: every ruling and boundary in `.forge/DECISIONS.md` that says deferred, harden, before release or before real data (waves 0 to 4); TASKS.md, "Harden / later"; SPEC §11.4 and §15. Each item was checked against the code on main; items that a later card or integration fix already closed are listed at the end and have no id.
> This file changes nothing: no code, no test, no other spec file. It supersedes the table "Harden / later" of TASKS.md as the list to work from (spec touch H-10).

**Triage.**
- **A** = fix before the v0.1.0 demo release: a false statement shown to the user, a correctness or safety risk that a demo can reach, or cheap and clearly beneficial.
- **B** = before real client data: belongs to the pre-production work of SPEC §11.4. Recorded, not built now.
- **C** = change request after the release, or dropped (the row says which).

A was applied strictly. The demo runs on fictional data with a handful of invited users; an item that matters only with real data, real billing or a hostile network is B, and polish that no criterion and no prototype screen asks for is C.

## 1. Open items

| ID | Item | Source | Area | Triage |
|---|---|---|---|---|
| H-1 | The notice after a one-click time whose answer was lost says "Η «Δοκιμή ξανά» δεν θα τα μετρήσει δύο φορές". In a tab left open for more than 24 hours the key has expired and the retry writes a second time, so the sentence is false there. Fix: once `IDEMPOTENCY_TTL_HOURS` have passed since the failed attempt (elapsed time, not a business date) the notice uses a second text without the claim; add the missing builder test for a retry that fails again and stays "lost" | ruling 2026-12-16T09:09:40.681Z | web | A |
| H-2 | `docs/deploy.md` describes exit code 64 of `create-admin` as "an unknown or missing option, or a password on the command line"; the command also answers 64 for any positional value. One phrase | ruling 2026-12-16T07:15:40.817Z | ops-docs | A |
| H-3 | The root `.env.example` does not name `MAX_BODY_SIZE`, while SPEC §17 says every variable is listed there. Add one commented line with the default `25MB` and "set only behind a proxy" (commented, so that `pnpm dev` from a copied file is unchanged) | ruling 2026-12-16T07:15:40.817Z | ops-docs | A |
| H-4 | Three things no browser check has seen, on the engine every user has (WebKit), at 390 px and 1440 px: Οικονομικά without data at 390 px; the owner select of the composer (fixed 12rem with ellipsis); the tables that are stacked with explicit roles (invoices ledger, users, external associates). A check by the design-director with captures, not a build: a finding that hides a control or data is fixed in the web batch, anything else joins H-36 to H-41 | rulings 2026-12-16T08:54:38.288Z, 2026-12-15T18:25:15.675Z, 2026-12-16T01:26:57.544Z | web | A |
| H-5 | SPEC §4.2 says "No deadlock is possible". Untrue for one case: a keyed write that takes over a key older than 24 hours can lose a deadlock (40P01, answered 500, nothing written) while the client or matter of that key's old entry is being purged. Spec touch (§3 below); the code fix is H-22 | boundary 2026-12-16T07:04:12.439Z | spec | A |
| H-6 | SPEC §4.2 says that a click whose answer was lost "is counted once". True only for the retry of the same attempt, in the same tab, within 24 hours; after a reload, in a second tab, after the 24 hours or on a fresh press it can be recorded twice. Spec touch; the product decision behind it is H-21 | boundary 2026-12-16T06:42:18.328Z | spec | A |
| H-7 | SPEC §11.2 lists what the client export holds and §3 marks `idempotency_keys` as privileged content; the export leaves the stored answers out. To confirm in the spec: they are transient copies (24 hours at most) of an entry whose note the export already carries, and they are deleted with the client. Spec touch, no code | ruling 2026-12-16T07:04:12.511Z | spec | A |
| H-8 | SPEC §6 says the SMTP time limits are `MAIL_TIMEOUTS` in `modules/mail/mailer.ts`, "code constants". As built there are two sources: `config/env.ts` (`withSmtpTimeouts`) appends the limits, and a DNS limit of 10 s, to `SMTP_URL`, and those win. Spec touch now; one source in code is H-58 | ruling 2026-12-16T06:55:53.391Z | spec | A |
| H-9 | Stale statements in SPEC §1, §12.4 and §15: `phases.build` holds 62 M since 16 Dec 2026, not 56 M; "the user has not seen the design" (§1 top risk 2, §15 row 2) is no longer true since his confirmation of 15 Dec 2026; §6 words exit code 64 as `docs/deploy.md` did (H-2) | rulings 2026-12-16T04:59:20.814Z, 2026-12-15T04:34:37.631Z | spec | A |
| H-10 | TASKS.md: "Harden / later" should point to this file, and the review focus of T-47 says that `/ICAL/` and doubled or trailing slashes get the 404 of an unknown token; as built they get the app-wide 404 and do not spend the IP's budget, which is what SPEC §4.10 says ("every other spelling that the router would decode") | ruling 2026-12-16T07:15:40.817Z | spec | A |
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

**Counts:** 63 open items: 10 A (4 to build or check, 6 spec touches), 24 B, 29 C.

## 2. A items in integration batches

Three batches at most were allowed; two are needed. **There is no api batch:** no open api item is a false statement to the user or a risk that a demo reaches (H-22, H-31 and H-32 need a client purge at the same moment, a database outage, or a change of a library default).

| Batch | Items | Files it touches | One line |
|---|---|---|---|
| **web** | H-1, H-4 | `apps/web/src/features/today/StepRow.tsx`, `apps/web/src/features/today/failures.ts` (the time of the failed attempt), `apps/web/src/features/today/StepRow.test.ts` or a new builder test beside it, `apps/web/messages/el/today.json` (one new key; `outcomeUnknown` stays as it is). H-4 touches no file unless the check finds a hidden control or hidden data, and then only under `apps/web/src/features/finance/**`, `features/composer/**` or `features/settings/users/**` | The lost-answer notice stops promising "not counted twice" once the key has expired; one WebKit pass over three places nobody has looked at |
| **ops/docs** | H-2, H-3 | `docs/deploy.md` (one phrase in the first-deploy section), `.env.example` (one commented line) | The exit-code text matches the command; the root example file names the one variable it lacked |

The two batches share no file. Spec touches H-5 to H-10 are the architect's, in `.forge/spec/**` only, and can be made while the batches run.

## 3. Spec touches to make later (sentences now known to be untrue or stale)

Not made in this commit. Each keeps `spec check` at 99: none adds or changes an acceptance row, a card or an NFR row.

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

_Left empty for the orchestrator: the security review runs in parallel._

