# Pre-production checklist

Nomodesk is demo-only. It holds fictional data. It is not cleared for real client data.
Do not enter real client data until every item below is closed, a signed data-processing agreement exists
(see [the template](dpa-template.md) and [the subprocessor list](subprocessors.md)), and the hosting decision is made.

These are manual steps. No automated test proves them. The items are the 12 of the product specification, section 11.4,
nearly verbatim (item 2 leaves out a sentence about the build schedule). Every item is a human action. Tick an item only when it is done and the evidence is kept. Under each item is where the repository can help.

- [ ] 1. A lawyer reviews the 9 templates (step order, "Πώς" notes, deadlines) and marks them reviewed.
  - The templates are in the app under Ευρετήριο. The demo seed loads the nine templates of the prototype.
- [ ] 2. Commercial agreement and IP ownership settled.
  - Outside the repository. Keep the signed agreement with the release notes.
- [ ] 3. Data-processing agreement signed; subprocessor list fixed (`docs/dpa-template.md`, `docs/subprocessors.md`).
  - Fill in both documents with the real parties and providers. Have a lawyer review the agreement.
- [ ] 4. EU-owned host chosen; disk encryption at rest on the VPS; encrypted off-host backups (`AGE_RECIPIENT`, `RCLONE_REMOTE`) and one passed restore drill with RPO 24 h and RTO 2 h (AC-OPS-2, deferred by ruling 2026-12-14T18:08:23.947Z).
  - `deploy/backup.sh` encrypts with `age` and copies offsite with `rclone`; set `BACKUP_REQUIRE_OFFSITE=1`. It refuses an unencrypted offsite copy (`RCLONE_REMOTE` set, `AGE_RECIPIENT` empty) with exit code 3.
  - `deploy/restore-drill.sh` restores the database into a throwaway container. It does not cover the storage archive and does not measure RPO or RTO. Those parts are manual. See [deploy.md](deploy.md#backup-and-restore).
  - Disk encryption and the host choice are outside the repository.
- [ ] 5. EU mail provider for `SMTP_URL`.
  - Set `SMTP_URL` and `MAIL_FROM` in `deploy/.env`. With `SMTP_URL` empty, mail is off.
- [ ] 6. DPIA screening; the bar association asked about cloud storage of client files.
  - The controller (the law office) does both. The product holds no DPIA.
- [ ] 7. Decision on malware scanning of uploads; external security review against OWASP ASVS level 1.
  - Version 1 does not scan uploads for malware. Files are checked by type from their bytes and are download-only.
- [ ] 8. The accountant confirms that recording invoices sits outside the myDATA obligation.
  - Version 1 records invoices. It does not issue them and does not talk to myDATA.
- [ ] 9. Name and trademark check (Nomodesk is rated risky).
  - Outside the repository.
- [ ] 10. Decision on the iCal feed with real data: step titles leave the server to every device that holds a feed URL, and to Apple when a calendar is subscribed through iCloud (section 4.10).
  - The feed URL is a credential. Step titles are free text. The api serves the feed on its canonical path only, and Caddy hides the token of that path in its logs. See [deploy.md](deploy.md#logs-and-calendar-feed-tokens).
- [ ] 11. `DEMO_MODE=false` and a fresh database, on which the practice and its first administrator are created with `node dist/cli/create-admin.js` (section 6).
  - `DEMO_MODE=false` is the default. Check `GET /config` on the server: `demoMode` must be `false`.
  - Run `create-admin` once on the fresh database, with the password piped on standard input, as shown in [deploy.md](deploy.md#first-deploy). It refuses a database that already holds a practice or a person (exit code 3).
  - The new practice has no categories and no templates. Add them in Ευρετήριο › Κατηγορίες before the office opens its first matter.
- [ ] 12. One run of `bash deploy/smoke-local.sh` by the operator on a machine with Docker, on the release commit, with its passing output kept with the release notes: the production images built, the stack booted with the `storage` profile, Garage initialised and `storage-check` passed. The `prod` job of CI runs the same script on every push; this is the operator's own check before the first deploy.
  - The script is in `deploy/smoke-local.sh`. See [deploy.md](deploy.md#checks-before-a-release).

When all 12 are ticked, record who closed each item and when, outside this file, and keep the evidence with the release notes.
