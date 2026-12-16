// The data-subject rights of SPEC §11.2, framework-free: what a client export holds, how a client is erased, and how a
// staff user is removed. The routes (routes.ts) add the session, the audit row, the rate limit and the HTTP shape.
//
// Client deletion, inside ONE transaction for every database row:
//   1. the client row `for update` (first lock, ruling "T-35 scope extension" of 15 Dec 2026): `openMatter` and
//      `recordInvoice` share-lock that row before inserting a row that references it, and an attachment insert takes
//      `for key share` on it through its foreign key, so a concurrent open, record or upload either committed before
//      (its rows are then deleted here) or waits and then finds no client (404); the deletion never fails with 23503;
//   2. the exact-name check (400 `client.confirm-name-mismatch`, nothing deleted);
//   3. row counts for the audit row; the client's invoices `for update` in id order and their payments counted;
//   4. invoices and payments (`financeRepo.deleteForClient`);
//   5. attachment rows (`attachmentsService.deleteForClient`), whose stored objects are removed only after COMMIT;
//   6. the event delete hooks of every entry (`app.eventDeleteHooks`), whose after-commit callbacks also wait for COMMIT;
//   7. the matters, with their people, named dates, chains, steps, entries and links by cascade;
//   8. the client row.
// The route writes the single audit row (ids and counts, never the name) in the same transaction, commits, and only then
// runs the after-commit callbacks. A rolled-back deletion therefore never loses a stored file; a failed object removal
// after COMMIT is reported by attachment id and leaves an orphaned object (no sweeper in v1, SPEC §8).
import { PROBLEM_CODES, type MyDataExport } from "@nomodesk/shared";
import type { Db, Tx } from "../../db/client.js";
import { problem } from "../../lib/problem.js";
import { attachmentsRepo, type AttachmentRow } from "../attachments/repo.js";
import { nameForType } from "../attachments/rules.js";
import { attachmentsService, type AfterCommit, type OrphanReporter } from "../attachments/service.js";
import type { ObjectStore } from "../attachments/storage/types.js";
import { auditRepo, type AuditRow } from "../audit/repo.js";
import type { EventDeleteHooks } from "../events/hooks.js";
import { financeRepo } from "../finance/repo.js";
import type { InvoiceRow, PaymentRow } from "../finance/service.js";
import { revokeForPerson } from "../ical/service.js";
import { peopleRepo, type PersonRow } from "../people/repo.js";
import { peopleService, toPerson } from "../people/service.js";
import { filePaths, matterFolders } from "./names.js";
import {
  privacyRepo,
  type AnchorDateExportRow,
  type ChainExportRow,
  type ClientExportRow,
  type EventExportRow,
  type LinkExportRow,
  type MatterExportRow,
  type MatterPersonRow,
  type PersonExportRow,
  type StepExportRow,
} from "./repo.js";

export const EXPORT_FORMAT = "nomodesk-client-export";
export const EXPORT_FORMAT_VERSION = 1;
/** SPEC §5.1: 5 client exports per hour per person. */
export const CLIENT_EXPORT_LIMIT = { max: 5, windowMs: 3_600_000 } as const;
/** Attempts of a client deletion that lost a deadlock (40P01) or a serialisation conflict (40001) to another writer. */
export const DELETE_ATTEMPTS = 3;

// --- small rules ----------------------------------------------------------------------------------------------------

/**
 * The deletion's confirmation: the typed name equals the stored name exactly. Both sides are compared in Unicode NFC
 * only, so a Greek name typed with combining accents still matches its precomposed spelling; case, spaces and
 * punctuation must match as stored (the short name never does, AC of the deletion).
 */
export function confirmsClientName(typed: string, stored: string): boolean {
  return typed.normalize("NFC") === stored.normalize("NFC");
}

/** The SQLSTATE of a pg error, or of the one Drizzle wraps as `cause`. */
export function sqlStateOf(error: unknown): string | null {
  let current: unknown = error;
  for (let depth = 0; depth < 3 && current && typeof current === "object"; depth += 1) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) return code;
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}

/** A transaction that lost a deadlock or a serialisation check rolled back completely and may simply run again. */
export function isRetryableConflict(error: unknown): boolean {
  const state = sqlStateOf(error);
  return state === "40P01" || state === "40001";
}

/** Runs `attempt` again (at most `attempts` times in all) while it fails with a retryable conflict. */
export async function withConflictRetry<T>(attempt: () => Promise<T>, attempts = DELETE_ATTEMPTS): Promise<T> {
  for (let n = 1; ; n += 1) {
    try {
      return await attempt();
    } catch (error) {
      if (n >= attempts || !isRetryableConflict(error)) throw error;
    }
  }
}

// --- client deletion ------------------------------------------------------------------------------------------------

/** What a deletion removed; every key is a count, so the audit row holds numbers only. */
export interface DeletionCounts {
  matterCount: number;
  stepCount: number;
  eventCount: number;
  linkCount: number;
  fileCount: number;
  invoiceCount: number;
  paymentCount: number;
}

export interface DeleteClientDeps {
  store: ObjectStore;
  /** False with STORAGE_DRIVER=off: a client with files is then refused (503) instead of orphaning its objects. */
  storageAvailable: boolean;
  onOrphan: OrphanReporter;
  eventDeleteHooks: Pick<EventDeleteHooks, "run">;
}

export interface DeletedClient {
  counts: DeletionCounts;
  /** Run only after COMMIT, in order; each one reports its own failures and never throws. */
  afterCommit: AfterCommit[];
}

/** Deletes one client and everything that hangs on it inside `tx` (see the order at the top of this file). */
export async function deleteClientRows(
  tx: Tx,
  input: { practiceId: string; clientId: string; confirmName: string },
  deps: DeleteClientDeps,
): Promise<DeletedClient> {
  const { practiceId, clientId } = input;
  const client = await privacyRepo.lockClientForUpdate(tx, practiceId, clientId);
  if (!client) throw problem(404, PROBLEM_CODES.notFound);
  if (!confirmsClientName(input.confirmName, client.name)) {
    throw problem(400, PROBLEM_CODES.clientConfirmName, {
      errors: [{ path: "confirmName", code: PROBLEM_CODES.clientConfirmName }],
    });
  }
  if (!deps.storageAvailable && (await attachmentsRepo.listForClient(tx, practiceId, clientId)).length > 0) {
    throw problem(503, PROBLEM_CODES.storageUnavailable);
  }

  const rows = await privacyRepo.countClientRows(tx, practiceId, clientId);
  const paymentCount = await privacyRepo.lockInvoicesAndCountPayments(tx, practiceId, clientId);
  const invoiceCount = await financeRepo.deleteForClient(tx, practiceId, clientId);
  const files = await attachmentsService.deleteForClient(tx, practiceId, clientId, {
    store: deps.store,
    onOrphan: deps.onOrphan,
  });
  const afterCommit: AfterCommit[] = [files.afterCommit];
  for (const eventId of await privacyRepo.eventIdsOfClient(tx, practiceId, clientId)) {
    afterCommit.push(...(await deps.eventDeleteHooks.run(tx, eventId)));
  }
  const matterCount = await privacyRepo.deleteMatters(tx, practiceId, clientId);
  if ((await privacyRepo.deleteClient(tx, practiceId, clientId)) !== 1) throw problem(404, PROBLEM_CODES.notFound);

  return {
    counts: { ...rows, matterCount, fileCount: files.count, invoiceCount, paymentCount },
    afterCommit,
  };
}

// --- user removal ---------------------------------------------------------------------------------------------------

export interface RemovedUser {
  /** The person fields the removal changed (names only), for the audit row. */
  fields: string[];
  /** 1 when a calendar feed was removed. */
  feedCount: number;
}

/** A person that holds nothing a removal would delete: inactive, without login and without e-mail. */
export function isRemovedUser(row: Pick<PersonRow, "active" | "email" | "authUserId" | "isAdmin">): boolean {
  return !row.active && row.email === null && row.authUserId === null && !row.isAdmin;
}

/** The person fields a removal clears on `row`, in a stable order. */
export function removalFields(row: Pick<PersonRow, "active" | "email" | "authUserId" | "isAdmin">): string[] {
  const fields: string[] = [];
  if (row.active) fields.push("active");
  if (row.isAdmin) fields.push("isAdmin");
  if (row.email !== null) fields.push("email");
  if (row.authUserId !== null) fields.push("authUserId");
  return fields;
}

/**
 * Removes a staff user inside `tx` (SPEC §11.2, §6.1): the last-admin guard first (it locks the admin rows before the
 * target row, the order every caller of the guard keeps), then the person row `for update`; sessions ended, invitation
 * and reset links voided, the login with its credential deleted, the e-mail cleared, the person set inactive, the admin
 * flag cleared (so a removed person never counts as an admin again, even if a later edit reactivates the row) and the
 * calendar feed removed. The person row itself stays, with its name, so authored entries, steps, audit rows and
 * invoices keep naming who did them. Null when the person was already removed (nothing changed, nothing to record).
 */
export async function removeUserRows(
  tx: Tx,
  input: { practiceId: string; personId: string },
  deps: { deleteAuthUser: (tx: Tx, authUserId: string) => Promise<void> },
): Promise<RemovedUser | null> {
  const { practiceId, personId } = input;
  await peopleService.assertNotLastAdmin(tx, practiceId, personId);
  const current = await peopleRepo.lockById(tx, practiceId, personId, "user");
  if (!current) throw problem(404, PROBLEM_CODES.notFound);

  const fields = removalFields(current);
  const authUserId = current.authUserId;
  if (authUserId) {
    await peopleRepo.deleteSessions(tx, authUserId);
    await peopleRepo.deleteVerifications(tx, authUserId);
  }
  if (fields.length > 0) {
    await peopleRepo.update(tx, practiceId, personId, { active: false, email: null, authUserId: null, isAdmin: false });
  }
  if (authUserId) await deps.deleteAuthUser(tx, authUserId);
  const feed = await revokeForPerson(tx, practiceId, personId);
  const feedCount = feed ? 1 : 0;
  if (fields.length === 0 && feedCount === 0) return null;
  return { fields, feedCount };
}

// --- own-data export ------------------------------------------------------------------------------------------------

/** `GET /me/export`: the caller's profile and every audit row the caller caused (SPEC §11.2), nothing else. */
export function buildMyDataExport(person: PersonRow, rows: readonly AuditRow[], exportedAt: Date): MyDataExport {
  return {
    exportedAt: exportedAt.toISOString(),
    person: toPerson(person),
    auditEntries: rows.map((row) => ({ ...toAccessLogEntry(row), actorName: person.fullName })),
  };
}

// --- client export --------------------------------------------------------------------------------------------------

export interface ClientExportData {
  client: ClientExportRow;
  matters: MatterExportRow[];
  matterPeople: MatterPersonRow[];
  anchorDates: AnchorDateExportRow[];
  chains: ChainExportRow[];
  steps: StepExportRow[];
  events: EventExportRow[];
  links: LinkExportRow[];
  attachments: AttachmentRow[];
  invoices: InvoiceRow[];
  payments: PaymentRow[];
  audit: AuditRow[];
  people: PersonExportRow[];
}

/**
 * Every row of one client, read in one REPEATABLE READ, read-only transaction so the document is a consistent snapshot;
 * null when the practice has no such client. Stored files are read later, outside any transaction (card note c).
 */
export async function collectClientExport(db: Db, practiceId: string, clientId: string): Promise<ClientExportData | null> {
  return db.transaction(
    async (tx) => {
      const client = await privacyRepo.client(tx, practiceId, clientId);
      if (!client) return null;
      const matters = await privacyRepo.matters(tx, practiceId, clientId);
      const matterIds = matters.map((m) => m.id);
      const events = await privacyRepo.events(tx, practiceId, matterIds);
      const finance = await financeRepo.listForClient(tx, practiceId, clientId);
      const data: Omit<ClientExportData, "people"> = {
        client,
        matters,
        matterPeople: await privacyRepo.matterPeople(tx, practiceId, matterIds),
        anchorDates: await privacyRepo.anchorDates(tx, practiceId, matterIds),
        chains: await privacyRepo.chains(tx, practiceId, matterIds),
        steps: await privacyRepo.steps(tx, practiceId, matterIds),
        events,
        links: await privacyRepo.links(tx, practiceId, events.map((e) => e.id)),
        attachments: await attachmentsRepo.listForClient(tx, practiceId, clientId),
        invoices: finance.invoices,
        payments: finance.payments,
        audit: await auditRepo.listForClient(tx, practiceId, clientId),
      };
      return { ...data, people: await privacyRepo.people(tx, practiceId, referencedPeople(data)) };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

/** Every person a row of the export names (creator, lead, owner, author, uploader, actor), sorted. */
export function referencedPeople(data: Omit<ClientExportData, "people">): string[] {
  const ids = new Set<string>();
  const add = (id: string | null | undefined) => {
    if (id) ids.add(id);
  };
  add(data.client.createdBy);
  for (const m of data.matters) {
    add(m.leadPersonId);
    add(m.createdBy);
  }
  for (const p of data.matterPeople) add(p.personId);
  for (const s of data.steps) {
    add(s.ownerPersonId);
    add(s.doneBy);
    add(s.createdBy);
  }
  for (const e of data.events) {
    add(e.authorPersonId);
    add(e.createdBy);
  }
  for (const a of data.attachments) add(a.uploadedBy);
  for (const i of data.invoices) add(i.createdBy);
  for (const p of data.payments) add(p.createdBy);
  for (const r of data.audit) add(r.actorPersonId);
  return [...ids].sort();
}

/** A row without the given keys (internal columns: practice, search keys, storage key). */
function omit<T extends object, K extends keyof T>(row: T, keys: readonly K[]): Omit<T, K> {
  const copy = { ...row };
  for (const key of keys) delete copy[key];
  return copy;
}

/** One audit row as the export and the own-data export show it. */
export function toAccessLogEntry(row: AuditRow) {
  return {
    id: row.id,
    at: row.at.toISOString(),
    actorPersonId: row.actorPersonId,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    clientId: row.clientId,
    matterId: row.matterId,
    ip: row.ip,
    requestId: row.requestId,
    meta: row.meta as Record<string, unknown>,
  };
}

/** The name of the plain-text notice of an incomplete export (ASCII, at the top level of the archive). */
export const INCOMPLETE_NOTICE_NAME = "INCOMPLETE.txt";

/**
 * The notice of an export from which stored files are missing, in English and Greek, with the count and nothing else
 * about the client: a person opening the ZIP sees it without reading the manifest.
 */
export function incompleteNotice(missingCount: number): string {
  return [
    "INCOMPLETE EXPORT",
    `${missingCount} stored file(s) could not be found and are NOT in this archive.`,
    "Their attachment ids are listed under missingAttachmentIds in manifest.json. Ask the administrator to check the file storage.",
    "",
    "ΜΗ ΠΛΗΡΗΣ ΕΞΑΓΩΓΗ",
    `${missingCount} αποθηκευμένο(-α) αρχείο(-α) δεν βρέθηκε(-αν) και ΔΕΝ περιλαμβάνεται(-ονται) σε αυτό το αρχείο.`,
    "Τα αναγνωριστικά τους αναφέρονται στο missingAttachmentIds του manifest.json. Ζητήστε από τον διαχειριστή να ελέγξει την αποθήκευση αρχείων.",
    "",
  ].join("\r\n");
}

/** One stored file of the archive: where it goes and what the database says about it. */
export interface ArchiveFile {
  attachmentId: string;
  storageKey: string;
  path: string;
  sizeBytes: number;
  sha256: string;
}

export interface ClientArchivePlan {
  /** The JSON documents written first, in this order. */
  documents: { name: string; body: string }[];
  /** The stored files, in the order of the attachment list. */
  files: ArchiveFile[];
  /** Numbers only: the meta of the `export` audit row. */
  counts: Omit<DeletionCounts, never>;
  /** The last entry of the archive; it lists every file and the attachments whose object was missing. */
  manifest(missingAttachmentIds: readonly string[]): string;
  /** The plain-text notice written at the top of the archive when stored files were missing (count only). */
  incompleteNotice(missingCount: number): string;
}

/**
 * What the ZIP of one client holds (SPEC §11.2): `client.json` (client, matters with their people, named dates, chains,
 * steps and entries with links and attachment metadata, invoices with payments, the people named), `access-log.json`
 * (the audit rows of the client) and `files/<matter code>/<file name>` with names made safe and unique (names.ts), then
 * `manifest.json` as the last entry.
 */
export function planClientArchive(data: ClientExportData, exportedAt: Date): ClientArchivePlan {
  const folders = matterFolders(data.matters.map((m) => ({ matterId: m.id, code: m.code })));
  const paths = filePaths(
    // A row stored before the upload check of SEC-2 may hold a name of another type (a.html holding a PDF): the archive,
    // like the download, names it with its stored type's extension (a.html.pdf), before the names are made unique.
    data.attachments.map((a) => ({ attachmentId: a.id, matterId: a.matterId, fileName: nameForType(a.fileName, a.mimeType) })),
    folders,
  );
  const byMatter = <T extends { matterId: string }>(rows: readonly T[], matterId: string) =>
    rows.filter((r) => r.matterId === matterId);

  const attachmentOut = (a: AttachmentRow) => ({ ...omit(a, ["storageKey"]), archivePath: paths.get(a.id) ?? null });
  const matters = data.matters.map((m) => ({
    ...omit(m, ["practiceId", "titleSearch"]),
    peopleIds: byMatter(data.matterPeople, m.id).map((p) => p.personId),
    anchorDates: byMatter(data.anchorDates, m.id).map((d) => omit(d, ["practiceId"])),
    chains: byMatter(data.chains, m.id).map((c) => omit(c, ["practiceId"])),
    steps: byMatter(data.steps, m.id).map((s) => omit(s, ["practiceId"])),
    events: byMatter(data.events, m.id).map((e) => ({
      ...omit(e, ["practiceId"]),
      links: data.links.filter((l) => l.eventId === e.id).map((l) => omit(l, ["practiceId"])),
      attachments: data.attachments.filter((a) => a.eventId === e.id).map(attachmentOut),
    })),
  }));
  const invoices = data.invoices.map((i) => ({
    ...omit(i, ["practiceId", "clientName", "clientShortName"]),
    payments: data.payments.filter((p) => p.invoiceId === i.id).map((p) => omit(p, ["practiceId"])),
  }));

  const clientDocument = {
    format: EXPORT_FORMAT,
    version: EXPORT_FORMAT_VERSION,
    exportedAt: exportedAt.toISOString(),
    client: omit(data.client, ["practiceId", "nameSearch"]),
    matters,
    invoices,
    people: data.people,
  };
  const accessLog = {
    format: EXPORT_FORMAT,
    version: EXPORT_FORMAT_VERSION,
    clientId: data.client.id,
    entries: data.audit.map(toAccessLogEntry),
  };

  const files: ArchiveFile[] = [];
  for (const a of data.attachments) {
    const path = paths.get(a.id);
    if (path) files.push({ attachmentId: a.id, storageKey: a.storageKey, path, sizeBytes: a.sizeBytes, sha256: a.sha256 });
  }

  return {
    documents: [
      { name: "client.json", body: JSON.stringify(clientDocument, null, 2) },
      { name: "access-log.json", body: JSON.stringify(accessLog, null, 2) },
    ],
    files,
    counts: {
      matterCount: data.matters.length,
      stepCount: data.steps.length,
      eventCount: data.events.length,
      linkCount: data.links.length,
      fileCount: files.length,
      invoiceCount: data.invoices.length,
      paymentCount: data.payments.length,
    },
    incompleteNotice,
    manifest: (missing) => {
      const missingSet = new Set(missing);
      return JSON.stringify(
        {
          format: EXPORT_FORMAT,
          version: EXPORT_FORMAT_VERSION,
          clientId: data.client.id,
          exportedAt: exportedAt.toISOString(),
          files: files
            .filter((f) => !missingSet.has(f.attachmentId))
            .map((f) => ({ path: f.path, attachmentId: f.attachmentId, sizeBytes: f.sizeBytes, sha256: f.sha256 })),
          missingAttachmentIds: [...missingSet],
          complete: missingSet.size === 0,
        },
        null,
        2,
      );
    },
  };
}
