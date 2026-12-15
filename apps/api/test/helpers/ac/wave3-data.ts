// Plumbing of the wave 3 acceptance tests of the GDPR routes, the business date, the link order and migration 0001: the
// demo seed with its ten files in an in-memory store, row snapshots of one client, audit rows written with SQL, a ZIP
// reader, and a schema of its own for the migration test (migrated only as far as 0000_init, dropped afterwards, never
// the worker's schema and never another test's). Everything goes through the public HTTP surface or plain SQL; nothing
// here imports a module that does not exist yet.
import { randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import AdmZip from "adm-zip";
import pg from "pg";
import { MIGRATIONS_FOLDER, runMigrations } from "../../../src/db/migrate.js";
import { FsObjectStore } from "../../../src/modules/attachments/storage/index.js";
import { truncateAll } from "../index.js";
import { testDatabaseUrl, workerDatabaseUrl } from "../../setup/pg.js";
import { personByName, seedDemo, sql } from "./office.js";
import { MemoryStore } from "./store.js";
import { appFor, SEEDED_NAMES, type SeededWorld } from "./wave2.js";

// --- The seed with its files ------------------------------------------------------------------------------------------

export interface FilesWorld extends SeededWorld {
  /** Holds the ten seeded objects, under the keys of the attachment rows, and is the store of the app. */
  store: MemoryStore;
}

async function readAll(stream: AsyncIterable<Buffer | string>): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  return Buffer.concat(chunks);
}

/**
 * The demo seed on the reference day with its ten files: the seed command writes them through the `fs` driver into a
 * scratch directory, and the objects are then copied into a MemoryStore that the app uses as its storage. Callers `mt`,
 * `np`, `tl`, `es` and `km`.
 */
export async function seededWorldWithFiles(): Promise<FilesWorld> {
  await truncateAll();
  const dir = mkdtempSync(path.join(tmpdir(), "nomodesk-w3-seed-"));
  const saved = { driver: process.env.STORAGE_DRIVER, dir: process.env.STORAGE_FS_DIR };
  process.env.STORAGE_DRIVER = "fs";
  process.env.STORAGE_FS_DIR = dir;
  try {
    await seedDemo();
  } finally {
    if (saved.driver === undefined) delete process.env.STORAGE_DRIVER;
    else process.env.STORAGE_DRIVER = saved.driver;
    if (saved.dir === undefined) delete process.env.STORAGE_FS_DIR;
    else process.env.STORAGE_FS_DIR = saved.dir;
  }
  const store = new MemoryStore();
  try {
    const fs = new FsObjectStore(dir);
    const rows = await sql<{ storage_key: string; mime_type: string }>(`select storage_key, mime_type from attachments`);
    for (const row of rows) store.objects.set(row.storage_key, { body: await readAll(await fs.get(row.storage_key)), contentType: row.mime_type });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const people = {
    mt: await personByName(SEEDED_NAMES.mt),
    np: await personByName(SEEDED_NAMES.np),
    tl: await personByName(SEEDED_NAMES.tl),
    es: await personByName(SEEDED_NAMES.es),
    km: await personByName(SEEDED_NAMES.km),
  };
  const app = await appFor(people, { storage: store, config: { STORAGE_DRIVER: "fs", STORAGE_FS_DIR: path.join(tmpdir(), "nomodesk-w3-unused") } as never });
  return { app, practiceId: people.mt.practiceId, ...people, store };
}

// --- Rows of one client -----------------------------------------------------------------------------------------------

export const clientIdByExactName = async (name: string): Promise<string> => {
  const rows = await sql<{ id: string }>(`select id from clients where name = $1`, [name]);
  if (rows.length !== 1) throw new Error(`expected exactly one client named ${name}, found ${rows.length}`);
  return (rows[0] as { id: string }).id;
};

export interface ClientRows {
  clientId: string;
  matterIds: string[];
  matterCodes: string[];
  stepIds: string[];
  eventIds: string[];
  linkIds: string[];
  attachmentIds: string[];
  storageKeys: string[];
  invoiceIds: string[];
  invoiceNumbers: string[];
  paymentIds: string[];
}

const column = async (text: string, params: unknown[]): Promise<string[]> =>
  (await sql<{ v: string }>(text, params)).map((row) => row.v);

/** The ids of everything that hangs on a client, read with SQL (the fixture list of the GDPR tests). */
export async function rowsOfClient(clientId: string): Promise<ClientRows> {
  const matterRows = await sql<{ id: string; code: string }>(`select id, code from matters where client_id = $1 order by code`, [clientId]);
  const matterIds = matterRows.map((row) => row.id);
  const byMatter = (table: string) => column(`select id::text as v from ${table} where matter_id = any($1::uuid[]) order by id`, [matterIds]);
  const eventIds = await byMatter("events");
  const invoiceRows = await sql<{ id: string; external_number: string }>(
    `select id, external_number from invoices where client_id = $1 order by external_number`,
    [clientId],
  );
  return {
    clientId,
    matterIds,
    matterCodes: matterRows.map((row) => row.code),
    stepIds: await byMatter("actions"),
    eventIds,
    linkIds: await column(`select id::text as v from event_links where event_id = any($1::uuid[]) order by id`, [eventIds]),
    attachmentIds: await column(`select id::text as v from attachments where client_id = $1 order by id`, [clientId]),
    storageKeys: await column(`select storage_key as v from attachments where client_id = $1 order by storage_key`, [clientId]),
    invoiceIds: invoiceRows.map((row) => row.id),
    invoiceNumbers: invoiceRows.map((row) => row.external_number),
    paymentIds: await column(`select id::text as v from payments where invoice_id = any($1::uuid[]) order by id`, [invoiceRows.map((row) => row.id)]),
  };
}

/** The row counts of every table a client deletion touches, for "nothing changed" comparisons. */
export async function businessRowCounts(): Promise<Record<string, number>> {
  const tables = ["clients", "matters", "actions", "chains", "events", "event_links", "attachments", "invoices", "payments"];
  const out: Record<string, number> = {};
  for (const table of tables) {
    const rows = await sql<{ n: string }>(`select count(*)::text as n from ${table}`);
    out[table] = Number(rows[0]?.n ?? 0);
  }
  return out;
}

/** Audit rows written directly (the recorder of the test app keeps its rows in memory, the export reads the table). */
export async function insertAuditRows(
  practiceId: string,
  spec: { actorPersonId: string; clientId: string | null; count: number },
): Promise<string[]> {
  const ids = Array.from({ length: spec.count }, () => randomUUID());
  await sql(
    `insert into audit_log (id, practice_id, at, actor_person_id, action, entity_type, entity_id, client_id, ip, request_id)
     select t.id, $1, now() - (t.n || ' minutes')::interval, $2, 'view', $4, $3, $3, '198.51.100.9', 'req-' || t.id
       from unnest($5::uuid[], $6::int[]) as t(id, n)`,
    [practiceId, spec.actorPersonId, spec.clientId, spec.clientId ? "client" : "today", ids, ids.map((_, i) => i + 1)],
  );
  return ids;
}

// --- ZIP ---------------------------------------------------------------------------------------------------------------

/** The files of a ZIP (directories left out) by entry name. */
export function readZip(bytes: Buffer): Map<string, Buffer> {
  const zip = new AdmZip(bytes);
  const files = new Map<string, Buffer>();
  for (const entry of zip.getEntries()) {
    if (!entry.isDirectory) files.set(entry.entryName, entry.getData());
  }
  return files;
}

// --- A schema of its own for the migration test ---------------------------------------------------------------------

export interface OwnSchema {
  name: string;
  url: string;
  query<T extends Record<string, unknown> = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  /** The SQLSTATE a statement fails with, or null when it succeeds. */
  stateOf(text: string, params?: unknown[]): Promise<string | null>;
}

/**
 * A schema created for one test, outside the per-worker schemas, and dropped when `run` ends (only that schema; the
 * name is unique per call). The URL puts it first on the search_path, like a worker schema.
 */
export async function withOwnSchema<T>(run: (schema: OwnSchema) => Promise<T>): Promise<T> {
  const name = `forge_t3own_${process.pid}_${randomUUID().replace(/-/g, "").slice(0, 10)}`;
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error("invalid schema name");
  const admin = new pg.Client({ connectionString: testDatabaseUrl() });
  await admin.connect();
  let client: pg.Client | null = null;
  try {
    await admin.query(`create schema "${name}"`);
    const url = workerDatabaseUrl(name);
    client = new pg.Client({ connectionString: url });
    await client.connect();
    const db = client;
    return await run({
      name,
      url,
      async query(text, params = []) {
        const { rows } = await db.query(text, params);
        return rows;
      },
      async stateOf(text, params = []) {
        try {
          await db.query(text, params);
          return null;
        } catch (error) {
          const code = (error as { code?: unknown }).code;
          return typeof code === "string" ? code : "unknown";
        }
      },
    });
  } finally {
    await client?.end().catch(() => {});
    await admin.query(`drop schema if exists "${name}" cascade`).catch(() => {});
    await admin.end().catch(() => {});
  }
}

/** Applies only `0000_init` to the schema behind `url`: a journal and a folder that hold that one migration. */
export async function migrateOnlyInit(url: string): Promise<void> {
  const dir = mkdtempSync(path.join(tmpdir(), "nomodesk-w3-mig-"));
  try {
    const journal = JSON.parse(readFileSync(path.join(MIGRATIONS_FOLDER, "meta", "_journal.json"), "utf8")) as {
      entries: Array<{ idx: number; tag: string }>;
    };
    const first = journal.entries.find((entry) => entry.idx === 0);
    if (!first) throw new Error("the journal has no first entry");
    mkdirSync(path.join(dir, "meta"));
    copyFileSync(path.join(MIGRATIONS_FOLDER, `${first.tag}.sql`), path.join(dir, `${first.tag}.sql`));
    writeFileSync(path.join(dir, "meta", "_journal.json"), JSON.stringify({ ...journal, entries: [first] }));
    await runMigrations(url, { migrationsFolder: dir });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export interface InitWorld {
  practiceId: string;
  personId: string;
  matterId: string;
  otherMatterId: string;
  eventId: string;
  chainId: string;
  /** The ids of the three links in the order of their ids, which is not the order they were inserted in. */
  linkIdsInIdOrder: string[];
  stepIds: string[];
}

/** One entry with three links and one chain with two steps, written to the schema as `0000_init` left it. */
export async function insertInitWorld(db: OwnSchema): Promise<InitWorld> {
  const one = async (text: string, params: unknown[]) => ((await db.query<{ id: string }>(text, params))[0] as { id: string }).id;
  const practiceId = await one(`insert into practices (name) values ('Γραφείο δοκιμής') returning id`, []);
  const personId = await one(
    `insert into people (practice_id, kind, full_name, initials, role_title, office, email, default_rate_cents, is_admin, active)
     values ($1, 'user', 'Μαρία Δοκιμής', 'ΜΔ', 'Εταίρος', 'Κέντρο', 'maria@office.example.test', 15000, true, true) returning id`,
    [practiceId],
  );
  const clientId = await one(
    `insert into clients (practice_id, name, type, name_search, created_by) values ($1, 'Πελάτης δοκιμής', 'legal', 'πελατης δοκιμης', $2) returning id`,
    [practiceId, personId],
  );
  const categoryId = await one(`insert into categories (practice_id, name, group_name, sort_order) values ($1, 'Ενοχικό', 'Αστικό', 1) returning id`, [practiceId]);
  const matter = (code: string, seq: number) =>
    one(
      `insert into matters (practice_id, client_id, code, year, seq, category_id, title, title_search, status, lead_person_id, opened_on, created_by)
       values ($1, $2, $3, 2026, $4, $5, 'Φάκελος δοκιμής', 'φακελος δοκιμης', 'active', $6, '2026-10-01', $6) returning id`,
      [practiceId, clientId, code, seq, categoryId, personId],
    );
  const matterId = await matter("Φ-2026/001", 1);
  const otherMatterId = await matter("Φ-2026/002", 2);
  const eventId = await one(
    `insert into events (practice_id, matter_id, occurred_on, minutes, kind, note, author_person_id, created_by)
     values ($1, $2, '2026-12-01', 0, 'note', 'Σημείωση δοκιμής', $3, $3) returning id`,
    [practiceId, matterId, personId],
  );
  // Inserted out of the order of their ids on purpose: the migration must number them by id.
  const linkIdsInIdOrder = [
    "00000000-0000-4000-8000-0000000000a1",
    "00000000-0000-4000-8000-0000000000a2",
    "00000000-0000-4000-8000-0000000000a3",
  ];
  for (const id of [linkIdsInIdOrder[2], linkIdsInIdOrder[0], linkIdsInIdOrder[1]]) {
    await db.query(`insert into event_links (id, practice_id, event_id, url, kind) values ($1, $2, $3, $4, 'other')`, [
      id, practiceId, eventId, `https://example.test/${String(id).slice(-2)}`,
    ]);
  }
  const chainId = await one(`insert into chains (practice_id, matter_id, name, version) values ($1, $2, 'Αλυσίδα δοκιμής', 1) returning id`, [practiceId, matterId]);
  const stepIds: string[] = [];
  for (const position of [1, 2]) {
    stepIds.push(
      await one(
        `insert into actions (practice_id, matter_id, chain_id, position, title, owner_person_id, due_on, created_by)
         values ($1, $2, $3, $4, $5, $6, '2026-12-20', $6) returning id`,
        [practiceId, matterId, chainId, position, `Βήμα ${position}`, personId],
      ),
    );
  }
  return { practiceId, personId, matterId, otherMatterId, eventId, chainId, linkIdsInIdOrder, stepIds };
}
