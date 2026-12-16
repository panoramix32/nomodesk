// Builder tests of the privacy module. Self-contained (src/ cannot import test/): its own pool on DATABASE_URL, its own
// SQL fixtures and in-memory object store. They cover the lock order of a client deletion against a concurrent invoice
// and matter open (made deterministic with a blocking connection and pg_blocking_pids, no timing), what a deletion
// leaves behind, rollback and after-commit behaviour, export file names, empty and broken exports, fail-closed audit
// rows, practice scope and the edges of user removal.
import { createHash, randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";
import AdmZip from "adm-zip";
import type { FastifyInstance, FastifyRequest, LightMyRequestResponse } from "fastify";
import pg from "pg";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AuditEntry, AuditRecorder } from "../../lib/audit.js";
import type { AuthContext } from "../../lib/types.js";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
const extraClients: pg.Client[] = [];
const apps: FastifyInstance[] = [];
afterEach(async () => {
  for (const client of extraClients.splice(0)) await client.end().catch(() => {});
  await Promise.all(apps.splice(0).map((app) => app.close()));
});
afterAll(async () => {
  await pool.end();
});

async function q<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  const { rows } = await pool.query(text, params);
  return rows as T[];
}
async function one(text: string, params: unknown[] = []): Promise<string> {
  return ((await q<{ id: string }>(text, params))[0] as { id: string }).id;
}
async function countOf(table: string, where = "true", params: unknown[] = []): Promise<number> {
  return Number((await q<{ n: string }>(`select count(*)::int as n from ${table} where ${where}`, params))[0]?.n ?? 0);
}
async function dataTables(): Promise<string[]> {
  const rows = await q<{ t: string }>(
    `select table_name as t from information_schema.tables where table_schema = current_schema() and table_type = 'BASE TABLE'
       and table_name not like '%drizzle%' order by table_name`,
  );
  return rows.map((r) => r.t);
}
/** An md5 of every row of every data table: "nothing changed" checks. */
async function digest(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const table of await dataTables()) {
    const rows = await q<{ d: string }>(`select coalesce(md5(string_agg(t::text, '|' order by t::text)), 'empty') as d from "${table}" t`);
    out[table] = rows[0]?.d ?? "empty";
  }
  return out;
}

// --- doubles ------------------------------------------------------------------------------------------------------------

class Recorder implements AuditRecorder {
  entries: AuditEntry[] = [];
  failing = false;
  async record(_db: unknown, entry: AuditEntry): Promise<void> {
    if (this.failing) throw new Error("audit down");
    this.entries.push(structuredClone(entry));
  }
  byAction(action: AuditEntry["action"]): AuditEntry[] {
    return this.entries.filter((e) => e.action === action);
  }
}

class Store {
  objects = new Map<string, Buffer>();
  async put(key: string, body: Buffer): Promise<void> {
    this.objects.set(key, Buffer.from(body));
  }
  async get(key: string): Promise<Readable> {
    const body = this.objects.get(key);
    if (!body) throw Object.assign(new Error("no such object"), { code: "NoSuchKey" });
    return Readable.from([body]);
  }
  async delete(key: string): Promise<void> {
    this.objects.delete(key);
  }
  async status(): Promise<"ok"> {
    return "ok";
  }
  keys(): string[] {
    return [...this.objects.keys()].sort();
  }
}

class Logs {
  chunks: string[] = [];
  stream = new Writable({
    write: (chunk: Buffer | string, _encoding, callback) => {
      this.chunks.push(chunk.toString());
      callback();
    },
  });
  text(): string {
    return this.chunks.join("");
  }
  records(): Array<Record<string, unknown>> {
    return this.text()
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  }
}

// --- world --------------------------------------------------------------------------------------------------------------

const IATRIKO = "Ιατρικό Κέντρο Καλαμαριάς Ι.Κ.Ε.";
const IATRIKO_SHORT = "Ιατρ. Κέντρο Καλαμαριάς";
const HEADER = "x-test-person";
const UNKNOWN = "00000000-0000-4000-8000-000000000001";
const TODAY = "2026-12-14";

interface Person {
  id: string;
  practiceId: string;
  isAdmin: boolean;
  authUserId: string | null;
}

interface ClientRows {
  matters: string[];
  steps: string[];
  events: string[];
  links: string[];
  attachments: string[];
  invoices: string[];
  payments: string[];
}

interface World {
  practiceId: string;
  mt: Person;
  np: Person;
  tl: Person;
  otherMt: Person;
  externalId: string;
  categoryId: string;
  client: string;
  otherClient: string;
  /** Ids of the rows of `client`. */
  mine: ClientRows;
  /** attachment id -> storage key, for the files of `client`, in insertion order. */
  keys: Map<string, string>;
  store: Store;
}

async function truncateAll(): Promise<void> {
  const tables = await dataTables();
  if (tables.length > 0) await q(`truncate ${tables.map((t) => `"${t}"`).join(", ")} cascade`);
}

async function person(
  practiceId: string,
  name: string,
  initials: string,
  options: { admin?: boolean; login?: boolean; kind?: string } = {},
): Promise<Person> {
  let authUserId: string | null = null;
  const email = `${randomUUID().slice(0, 8)}@office.example.test`;
  if (options.login) {
    authUserId = `auth-${randomUUID()}`;
    await q(`insert into auth_user (id, name, email) values ($1, $2, $3)`, [authUserId, name, email]);
    await q(`insert into auth_account (id, account_id, provider_id, user_id, password) values ($1, $2, 'credential', $2, 'fake-hash-test')`, [
      `acc-${randomUUID()}`,
      authUserId,
    ]);
  }
  const id = await one(
    `insert into people (practice_id, kind, full_name, initials, email, default_rate_cents, is_admin, auth_user_id)
     values ($1, $2, $3, $4, $5, 10000, $6, $7) returning id`,
    [practiceId, options.kind ?? "user", name, initials, email, options.admin ?? false, authUserId],
  );
  return { id, practiceId, isAdmin: options.admin ?? false, authUserId };
}

/** A client with one chain of two steps, one entry with a link and two files named alike per matter, and a paid invoice. */
async function clientWithRows(
  w: Pick<World, "practiceId" | "mt" | "np" | "categoryId" | "store">,
  name: string,
  short: string,
  codes: string[],
): Promise<{ clientId: string; rows: ClientRows; keys: Map<string, string> }> {
  const clientId = await one(
    `insert into clients (practice_id, name, short_name, type, name_search, created_by) values ($1, $2, $3, 'legal', lower($2), $4) returning id`,
    [w.practiceId, name, short, w.mt.id],
  );
  const rows: ClientRows = { matters: [], steps: [], events: [], links: [], attachments: [], invoices: [], payments: [] };
  const keys = new Map<string, string>();
  for (const code of codes) {
    const [, year, seq] = /(\d{4})\/(\d+)$/.exec(code) as RegExpExecArray;
    const matterId = await one(
      `insert into matters (practice_id, client_id, code, year, seq, category_id, title, title_search, status, lead_person_id, opened_on, created_by)
       values ($1, $2, $3, $4, $5, $6, 'Φάκελος', 'φακελος', 'active', $7, '2026-10-01', $7) returning id`,
      [w.practiceId, clientId, code, Number(year), Number(seq), w.categoryId, w.mt.id],
    );
    rows.matters.push(matterId);
    await q(`insert into matter_people (practice_id, matter_id, person_id) values ($1, $2, $3)`, [w.practiceId, matterId, w.np.id]);
    const chainId = await one(`insert into chains (practice_id, matter_id, name) values ($1, $2, 'Αλυσίδα') returning id`, [w.practiceId, matterId]);
    for (const position of [1, 2]) {
      rows.steps.push(
        await one(
          `insert into actions (practice_id, matter_id, chain_id, position, title, owner_person_id, due_on, created_by)
           values ($1, $2, $3, $4, 'Βήμα', $5, '2026-12-20', $5) returning id`,
          [w.practiceId, matterId, chainId, position, w.np.id],
        ),
      );
    }
    const eventId = await one(
      `insert into events (practice_id, matter_id, occurred_on, minutes, kind, note, author_person_id, created_by)
       values ($1, $2, '2026-12-01', 30, 'note', 'Σημείωση', $3, $3) returning id`,
      [w.practiceId, matterId, w.np.id],
    );
    rows.events.push(eventId);
    rows.links.push(
      await one(`insert into event_links (practice_id, event_id, url, kind, position) values ($1, $2, 'https://example.test/a', 'other', 0) returning id`, [
        w.practiceId,
        eventId,
      ]),
    );
    for (const fileName of ["Αίτηση.pdf", "Αίτηση.pdf"]) {
      const id = randomUUID();
      const key = `p/${w.practiceId}/c/${clientId}/m/${matterId}/${id}`;
      const bytes = Buffer.from(`%PDF ${id}`);
      await q(
        `insert into attachments (id, practice_id, event_id, matter_id, client_id, file_name, mime_type, size_bytes, sha256, storage_key, uploaded_by)
         values ($1, $2, $3, $4, $5, $6, 'application/pdf', $7, $8, $9, $10)`,
        [id, w.practiceId, eventId, matterId, clientId, fileName, bytes.length, createHash("sha256").update(bytes).digest("hex"), key, w.np.id],
      );
      await w.store.put(key, bytes);
      rows.attachments.push(id);
      keys.set(id, key);
    }
  }
  const invoiceId = await one(
    `insert into invoices (practice_id, client_id, external_number, issued_on, net_cents, vat_rate_bp, gross_cents, created_by)
     values ($1, $2, $3, '2026-11-01', 10000, 2400, 12400, $4) returning id`,
    [w.practiceId, clientId, `Α-${randomUUID().slice(0, 6)}`, w.mt.id],
  );
  rows.invoices.push(invoiceId);
  rows.payments.push(
    await one(`insert into payments (practice_id, invoice_id, received_on, amount_cents, created_by) values ($1, $2, '2026-11-10', 5000, $3) returning id`, [
      w.practiceId,
      invoiceId,
      w.mt.id,
    ]),
  );
  return { clientId, rows, keys };
}

async function buildWorld(): Promise<World> {
  await truncateAll();
  const practiceId = await one(`insert into practices (name) values ('Γραφείο Α') returning id`);
  const otherPracticeId = await one(`insert into practices (name) values ('Γραφείο Β') returning id`);
  const mt = await person(practiceId, "Μαρία Θεοδωρίδου", "ΜΘ", { admin: true, login: true });
  const np = await person(practiceId, "Νίκος Παπαδάκης", "ΝΠ", { login: true });
  const tl = await person(practiceId, "Θοδωρής Λαμπρόπουλος", "ΘΛ", { login: true });
  const externalId = (await person(practiceId, "Εξωτερικός Συνεργάτης", "ΕΣ", { kind: "external" })).id;
  const otherMt = await person(otherPracticeId, "Ξένη Διαχειρίστρια", "ΞΔ", { admin: true, login: true });
  const categoryId = await one(`insert into categories (practice_id, name, group_name, sort_order) values ($1, 'Ενοχικό', 'Αστικό', 1) returning id`, [
    practiceId,
  ]);
  const store = new Store();
  const base = { practiceId, mt, np, categoryId, store };
  const mine = await clientWithRows(base, IATRIKO, IATRIKO_SHORT, ["Φ-2026/041", "Φ-2026/042"]);
  const other = await clientWithRows(base, "Άλλος Πελάτης Α.Ε.", "Άλλος", ["Φ-2026/050"]);
  return {
    practiceId, mt, np, tl, otherMt, externalId, categoryId, client: mine.clientId, otherClient: other.clientId, mine: mine.rows,
    keys: mine.keys, store,
  };
}

async function start(
  w: World,
  options: { logs?: Logs; storageOff?: boolean } = {},
): Promise<{ app: FastifyInstance; audit: Recorder }> {
  const audit = new Recorder();
  const callers: Record<string, Person> = { mt: w.mt, np: w.np, tl: w.tl, otherMt: w.otherMt };
  const app = await buildApp({
    config: {
      LOG_LEVEL: options.logs ? "info" : "silent",
      STORAGE_DRIVER: options.storageOff ? "off" : "fs",
      STORAGE_FS_DIR: join(tmpdir(), "nomodesk-privacy-unused"),
    } as never,
    audit,
    storage: w.store,
    ...(options.logs ? { logStream: options.logs.stream } : {}),
    sessionResolver: async (request: FastifyRequest): Promise<AuthContext | null> => {
      const who = callers[String(request.headers[HEADER] ?? "")];
      if (!who) return null;
      return { personId: who.id, practiceId: who.practiceId, isAdmin: who.isAdmin, authUserId: who.authUserId ?? `auth-${who.id}` };
    },
  });
  apps.push(app);
  return { app, audit };
}

/** One request as the named caller, started at once (light-my-request runs a request only once it is awaited). */
function call(
  app: FastifyInstance,
  who: string,
  method: "GET" | "POST" | "DELETE",
  url: string,
  payload?: unknown,
): Promise<LightMyRequestResponse> {
  return Promise.resolve(
    app.inject({ method, url, headers: { [HEADER]: who }, ...(payload === undefined ? {} : { payload: payload as object }) }),
  );
}

const codeOf = (res: LightMyRequestResponse) => (JSON.parse(res.body) as { code?: string }).code;
const entryNames = (bytes: Buffer) =>
  new AdmZip(bytes)
    .getEntries()
    .filter((e) => !e.isDirectory)
    .map((e) => e.entryName);

/** A connection of its own, driven by hand. */
async function connection(): Promise<{ db: pg.Client; pid: number }> {
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  extraClients.push(db);
  const rows = await db.query<{ pid: number }>("select pg_backend_pid() as pid");
  return { db, pid: (rows.rows[0] as { pid: number }).pid };
}

/**
 * Waits (by polling the lock graph, never by a fixed delay) until a backend is blocked by `pid`; returns its pid. Polls
 * on a connection of its own outside any transaction: pg_stat_activity is a snapshot held for a whole transaction.
 */
async function blockedBy(pid: number): Promise<number> {
  const { db } = await connection();
  for (let i = 0; i < 1500; i += 1) {
    const rows = await db.query<{ pid: number }>("select pid from pg_stat_activity where $1 = any(pg_blocking_pids(pid))", [pid]);
    if (rows.rows[0]) return rows.rows[0].pid;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`no backend became blocked by ${pid}`);
}

// --- tests --------------------------------------------------------------------------------------------------------------

describe("client deletion: lock order against concurrent writes", () => {
  it("an invoice recorded while the deletion holds the client row waits and then answers 404; the deletion never fails on a foreign key", async () => {
    const w = await buildWorld();
    const { app } = await start(w);
    const blocker = await connection();
    await blocker.db.query("begin");
    // Holds the client's invoices: the deletion takes the client row first, then waits here.
    await blocker.db.query("select id from invoices where client_id = $1 for update", [w.client]);

    const deletion = call(app, "mt", "DELETE", `/clients/${w.client}`, { confirmName: IATRIKO });
    const deletionPid = await blockedBy(blocker.pid);
    const held = await blocker.db.query<{ n: number }>(
      `select count(*)::int as n from pg_locks l join pg_class c on c.oid = l.relation
        where l.pid = $1 and l.granted and c.relname = 'clients' and l.mode = 'RowShareLock'`,
      [deletionPid],
    );
    expect(held.rows[0]?.n, "the deletion already holds a row lock on clients").toBeGreaterThan(0);

    const invoice = call(app, "np", "POST", "/invoices", { clientId: w.client, externalNumber: "Τ-7001", issuedOn: TODAY, netCents: 10_000 });
    await blockedBy(deletionPid);
    await blocker.db.query("commit");

    const [deleted, recorded] = await Promise.all([deletion, invoice]);
    expect(deleted.statusCode).toBe(204);
    expect(recorded.statusCode).toBe(404);
    expect(codeOf(recorded)).toBe("not-found");
    expect(await countOf("invoices", "external_number = $1", ["Τ-7001"])).toBe(0);
    expect(await countOf("clients", "id = $1", [w.client])).toBe(0);
  });

  it("a matter opened while the deletion holds the client row waits and then answers 404", async () => {
    const w = await buildWorld();
    const { app } = await start(w);
    const blocker = await connection();
    await blocker.db.query("begin");
    await blocker.db.query("select id from invoices where client_id = $1 for update", [w.client]);

    const deletion = call(app, "mt", "DELETE", `/clients/${w.client}`, { confirmName: IATRIKO });
    const deletionPid = await blockedBy(blocker.pid);
    const open = call(app, "np", "POST", "/matters", {
      clientId: w.client, categoryId: w.categoryId, title: "Νέος φάκελος κατά τη διαγραφή", leadPersonId: w.np.id,
    });
    await blockedBy(deletionPid);
    await blocker.db.query("commit");

    const [deleted, opened] = await Promise.all([deletion, open]);
    expect(deleted.statusCode).toBe(204);
    expect(opened.statusCode).toBe(404);
    expect(await countOf("matters", "client_id = $1", [w.client])).toBe(0);
    expect(await countOf("matters", "title = $1", ["Νέος φάκελος κατά τη διαγραφή"])).toBe(0);
  });

  it("a matter and an invoice inserted under the client's share lock just before the deletion are deleted with it", async () => {
    const w = await buildWorld();
    const { app, audit } = await start(w);
    const writer = await connection();
    await writer.db.query("begin");
    await writer.db.query("select id from clients where id = $1 for share", [w.client]);
    await writer.db.query(
      `insert into matters (practice_id, client_id, code, year, seq, category_id, title, title_search, status, lead_person_id, opened_on, created_by)
       values ($1, $2, 'Φ-2026/990', 2026, 990, $3, 'Φάκελος της ίδιας στιγμής', 'φακελος', 'active', $4, $5, $4)`,
      [w.practiceId, w.client, w.categoryId, w.np.id, TODAY],
    );
    await writer.db.query(
      `insert into invoices (practice_id, client_id, external_number, issued_on, net_cents, vat_rate_bp, gross_cents, created_by)
       values ($1, $2, 'Τ-7002', $3, 1000, 2400, 1240, $4)`,
      [w.practiceId, w.client, TODAY, w.np.id],
    );

    const deletion = call(app, "mt", "DELETE", `/clients/${w.client}`, { confirmName: IATRIKO });
    await blockedBy(writer.pid);
    await writer.db.query("commit");

    expect((await deletion).statusCode).toBe(204);
    expect(await countOf("matters", "client_id = $1", [w.client])).toBe(0);
    expect(await countOf("invoices", "external_number = $1", ["Τ-7002"])).toBe(0);
    expect(audit.byAction("delete")[0]?.meta).toMatchObject({ matterCount: 3, invoiceCount: 2 });
  });
});

describe("client deletion: what remains", () => {
  it("leaves no id and no name of the client in any table, the access log aside, and keeps the other client whole", async () => {
    const w = await buildWorld();
    const { app, audit } = await start(w);
    const otherBefore = await countOf("attachments", "client_id = $1", [w.otherClient]);
    const otherKeys = w.store.keys().filter((k) => k.includes(w.otherClient));
    const res = await call(app, "mt", "DELETE", `/clients/${w.client}`, { confirmName: IATRIKO });
    expect(res.statusCode).toBe(204);

    const needles = [w.client, ...Object.values(w.mine).flat(), IATRIKO, IATRIKO_SHORT, "Φ-2026/041", "Φ-2026/042"];
    const offenders: string[] = [];
    for (const table of await dataTables()) {
      if (table === "audit_log") continue;
      const rows = await q<{ t: string }>(`select t::text as t from "${table}" t`);
      for (const needle of needles) if (rows.some((r) => r.t.includes(needle))) offenders.push(`${table}: ${needle}`);
    }
    expect(offenders).toEqual([]);
    expect(w.store.keys().some((k) => k.includes(w.client)), "no object of the client is left").toBe(false);
    expect(w.store.keys().filter((k) => k.includes(w.otherClient))).toEqual(otherKeys);
    expect(await countOf("attachments", "client_id = $1", [w.otherClient])).toBe(otherBefore);

    expect(audit.entries).toHaveLength(1);
    expect(audit.entries[0]).toMatchObject({ action: "delete", entityType: "client", entityId: w.client, clientId: w.client });
    expect(audit.entries[0]?.meta).toEqual({
      matterCount: 2, stepCount: 4, eventCount: 2, linkCount: 2, fileCount: 4, invoiceCount: 1, paymentCount: 1,
    });
    expect(JSON.stringify(audit.entries[0])).not.toContain("Καλαμαριάς");
  });

  it("rolls every row back and keeps every object when the audit insert fails", async () => {
    const w = await buildWorld();
    const { app, audit } = await start(w);
    const before = await digest();
    const keys = w.store.keys();
    audit.failing = true;
    const res = await call(app, "mt", "DELETE", `/clients/${w.client}`, { confirmName: IATRIKO });
    expect(res.statusCode).toBe(500);
    expect(await digest()).toEqual(before);
    expect(w.store.keys()).toEqual(keys);
  });

  it("answers 204 when an object cannot be removed after the commit, and reports it by attachment id only", async () => {
    const w = await buildWorld();
    const logs = new Logs();
    const { app } = await start(w, { logs });
    const [failingId, failingKey] = [...w.keys.entries()][0] as [string, string];
    const original = w.store.delete.bind(w.store);
    w.store.delete = async (key: string) => {
      if (key === failingKey) throw Object.assign(new Error(`refused ${key}`), { code: "ServiceUnavailable" });
      await original(key);
    };

    const res = await call(app, "mt", "DELETE", `/clients/${w.client}`, { confirmName: IATRIKO });
    expect(res.statusCode).toBe(204);
    expect(await countOf("attachments", "client_id = $1", [w.client])).toBe(0);
    expect(w.store.keys().filter((k) => k.includes(w.client)), "only the orphaned object is left").toEqual([failingKey]);
    const orphan = logs.records().find((r) => r.reason === "delete-failed");
    expect(orphan).toMatchObject({ attachmentId: failingId, errorCode: "ServiceUnavailable" });
    const text = logs.text();
    expect(text).not.toContain(failingKey);
    expect(text).not.toContain("Καλαμαριάς");
    expect(text).not.toContain("Αίτηση");
  });

  it("refuses a mismatched name, a missing body and an unknown client without deleting anything", async () => {
    const w = await buildWorld();
    const { app, audit } = await start(w);
    const before = await digest();
    const wrong = await call(app, "mt", "DELETE", `/clients/${w.client}`, { confirmName: IATRIKO_SHORT });
    expect(wrong.statusCode).toBe(400);
    expect(codeOf(wrong)).toBe("client.confirm-name-mismatch");
    expect(wrong.body).not.toContain("Καλαμαριάς");
    expect((await call(app, "mt", "DELETE", `/clients/${w.client}`, { confirmName: `${IATRIKO} ` })).statusCode).toBe(400);
    expect((await call(app, "mt", "DELETE", `/clients/${UNKNOWN}`, { confirmName: IATRIKO })).statusCode).toBe(404);
    expect((await call(app, "mt", "DELETE", `/clients/${w.client}`)).statusCode).toBe(400);
    expect(await digest()).toEqual(before);
    expect(audit.entries).toEqual([]);
  });
});

describe("client export: archive, names and failures", () => {
  it("makes hostile and duplicate file names safe and unique, marks a missing object (INCOMPLETE.txt, complete false), and sends no-store with an ASCII file name", async () => {
    const w = await buildWorld();
    const logs = new Logs();
    const { app, audit } = await start(w, { logs });
    const [first, second] = [...w.keys.entries()] as Array<[string, string]>;
    await q(`update attachments set file_name = $2 where id = $1`, [first?.[0], "../../evil\u202efdp.exe"]);
    w.store.objects.delete(second?.[1] as string);

    const res = await call(app, "mt", "GET", `/clients/${w.client}/export`);
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("application/zip");
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["content-disposition"]).toBe(`attachment; filename="client-export-${w.client}.zip"`);
    const names = entryNames(res.rawPayload);
    expect(names.slice(0, 2)).toEqual(["client.json", "access-log.json"]);
    expect(names.at(-1)).toBe("manifest.json");
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(names.length);
    for (const name of names) {
      expect(name).toMatch(/^(client\.json|access-log\.json|manifest\.json|INCOMPLETE\.txt|files\/[^/\\]+\/[^/\\]+)$/);
      expect(name.split("/").some((part) => part === ".." || part.startsWith("."))).toBe(false);
      expect(name).not.toMatch(/[\u0000-\u001f\u202a-\u202e]/);
    }
    // The stored type is PDF, so the archive name ends in .pdf whatever the stored name claims (SEC-2).
    expect(names.filter((n) => n.startsWith("files/")).sort()).toEqual(
      ["files/Φ-2026-041/-..-evilfdp.exe.pdf", "files/Φ-2026-042/Αίτηση (2).pdf", "files/Φ-2026-042/Αίτηση.pdf"].sort(),
    );
    const zip = new AdmZip(res.rawPayload);
    const manifest = JSON.parse(zip.getEntry("manifest.json")?.getData().toString("utf8") ?? "{}") as Record<string, unknown>;
    expect(manifest).toMatchObject({ missingAttachmentIds: [second?.[0]], complete: false });
    expect(names.at(-2), "a person opening the ZIP sees the notice at the top level").toBe("INCOMPLETE.txt");
    const notice = zip.getEntry("INCOMPLETE.txt")?.getData().toString("utf8") ?? "";
    expect(notice).toContain("1 stored file(s)");
    expect(notice).not.toContain(second?.[0] as string);
    expect(notice).not.toContain("Καλαμαριάς");
    const clientText = zip.getEntry("client.json")?.getData().toString("utf8") ?? "";
    expect(clientText).not.toContain(w.otherClient);
    expect(clientText).not.toContain("p/");
    expect(audit.entries).toEqual([
      expect.objectContaining({
        action: "export", entityType: "client", entityId: w.client, clientId: w.client, meta: expect.objectContaining({ fileCount: 4 }),
      }),
    ]);
    const text = logs.text();
    expect(text).toContain(second?.[0]);
    for (const secret of ["Αίτηση", "evil", "Καλαμαριάς", second?.[1] as string]) expect(text).not.toContain(secret);
  });

  it("exports a client with no matters and no files as a valid ZIP", async () => {
    const w = await buildWorld();
    const { app } = await start(w);
    const clientId = await one(
      `insert into clients (practice_id, name, type, name_search, created_by) values ($1, 'Πελάτης χωρίς φακέλους', 'legal', 'πελατης', $2) returning id`,
      [w.practiceId, w.mt.id],
    );
    const res = await call(app, "mt", "GET", `/clients/${clientId}/export`);
    expect(res.statusCode).toBe(200);
    expect(entryNames(res.rawPayload)).toEqual(["client.json", "access-log.json", "manifest.json"]);
    const doc = JSON.parse(new AdmZip(res.rawPayload).getEntry("client.json")?.getData().toString("utf8") ?? "{}") as Record<string, unknown>;
    expect(doc).toMatchObject({ client: { id: clientId }, matters: [], invoices: [] });
  });

  it("fails closed: no archive when the audit insert fails", async () => {
    const w = await buildWorld();
    const { app, audit } = await start(w);
    audit.failing = true;
    const res = await call(app, "mt", "GET", `/clients/${w.client}/export`);
    expect(res.statusCode).toBe(500);
    expect(res.headers["content-type"] ?? "").not.toContain("application/zip");
  });

  it("cuts the response off when a stored file breaks mid-stream, after the audit row was written, and logs no storage path", async () => {
    const w = await buildWorld();
    const logs = new Logs();
    const { app, audit } = await start(w, { logs });
    const path = "/srv/garage/data/objects/p/secret-path-segment";
    w.store.get = async () =>
      new Readable({
        read() {
          this.push(Buffer.alloc(4096, 7));
          this.destroy(Object.assign(new Error(`EIO: i/o error, read ${path}`), { code: "EIO", path }));
        },
      });
    let payload: Buffer | null = null;
    try {
      payload = (await call(app, "mt", "GET", `/clients/${w.client}/export`)).rawPayload;
    } catch {
      payload = null;
    }
    if (payload !== null) {
      const bytes = payload;
      expect(() => new AdmZip(bytes).getEntries(), "a cut-off archive is not a readable ZIP").toThrow();
    }
    expect(audit.byAction("export")).toHaveLength(1);
    const text = logs.text();
    expect(text, "the failure is logged").toContain("client export stopped");
    expect(text).not.toContain("secret-path-segment");
    expect(text).not.toContain("/srv/garage");
    expect(text).not.toContain("i/o error");
  });

  it("answers 503 for a client with files when storage is off, before any audit row and without deleting", async () => {
    const w = await buildWorld();
    const { app, audit } = await start(w, { storageOff: true });
    const before = await digest();
    expect((await call(app, "mt", "GET", `/clients/${w.client}/export`)).statusCode).toBe(503);
    expect((await call(app, "mt", "DELETE", `/clients/${w.client}`, { confirmName: IATRIKO })).statusCode).toBe(503);
    expect(await digest()).toEqual(before);
    expect(audit.entries).toEqual([]);
  });
});

describe("practice scope", () => {
  it("answers another practice's admin with the same 404 as an unknown id and changes nothing", async () => {
    const w = await buildWorld();
    const { app } = await start(w);
    const before = await digest();
    const pairs = [
      ["GET", `/clients/${w.client}/export`, `/clients/${UNKNOWN}/export`, undefined],
      ["DELETE", `/clients/${w.client}`, `/clients/${UNKNOWN}`, { confirmName: IATRIKO }],
      ["DELETE", `/users/${w.np.id}`, `/users/${UNKNOWN}`, undefined],
    ] as const;
    for (const [method, foreign, missing, payload] of pairs) {
      const a = await call(app, "otherMt", method, foreign, payload);
      const b = await call(app, "otherMt", method, missing, payload);
      expect(a.statusCode, `${method} ${foreign}`).toBe(404);
      expect(b.statusCode).toBe(404);
      expect({ ...JSON.parse(a.body), requestId: "" }).toEqual({ ...JSON.parse(b.body), requestId: "" });
    }
    expect(await digest()).toEqual(before);
  });
});

describe("user removal and own-data export", () => {
  it("removes login, sessions, links, e-mail and feed with one row; is idempotent; refuses an external; keeps the name", async () => {
    const w = await buildWorld();
    const { app, audit } = await start(w);
    const authUserId = w.tl.authUserId as string;
    await q(`insert into auth_session (id, expires_at, token, user_id) values ('s-tl-test', now() + interval '1 day', 'token-tl-fake-test', $1)`, [
      authUserId,
    ]);
    await q(
      `insert into auth_verification (id, identifier, value, expires_at) values ('v-tl-test', 'reset-password:fake-test', $1, now() + interval '1 day')`,
      [authUserId],
    );
    await q(`insert into calendar_feeds (practice_id, person_id, token_hash) values ($1, $2, $3)`, [
      w.practiceId,
      w.tl.id,
      createHash("sha256").update("fake-feed-test").digest("hex"),
    ]);

    expect((await call(app, "mt", "DELETE", `/users/${w.tl.id}`)).statusCode).toBe(204);
    const gone = [
      ["auth_user", "id = $1"],
      ["auth_account", "user_id = $1"],
      ["auth_session", "user_id = $1"],
      ["auth_verification", "value = $1"],
    ] as const;
    for (const [table, where] of gone) expect(await countOf(table, where, [authUserId]), table).toBe(0);
    expect(await countOf("calendar_feeds", "person_id = $1", [w.tl.id])).toBe(0);
    expect(await q(`select full_name, active, email, auth_user_id from people where id = $1`, [w.tl.id])).toEqual([
      { full_name: "Θοδωρής Λαμπρόπουλος", active: false, email: null, auth_user_id: null },
    ]);
    expect(audit.entries).toEqual([
      expect.objectContaining({
        action: "remove", entityType: "person", entityId: w.tl.id, meta: { fields: ["active", "email", "authUserId"], feedCount: 1 },
      }),
    ]);

    expect((await call(app, "mt", "DELETE", `/users/${w.tl.id}`)).statusCode).toBe(204);
    expect(audit.entries, "a repeated removal records nothing").toHaveLength(1);
    expect((await call(app, "mt", "DELETE", `/users/${w.externalId}`)).statusCode).toBe(404);
    expect((await call(app, "np", "DELETE", `/users/${w.tl.id}`)).statusCode).toBe(403);
  });

  it("clears the admin flag of a removed admin and refuses her reactivation, so she never counts for the last-admin guard", async () => {
    const w = await buildWorld();
    const { app, audit } = await start(w);
    await q(`update people set is_admin = true where id = $1`, [w.tl.id]);
    expect((await call(app, "mt", "DELETE", `/users/${w.tl.id}`)).statusCode).toBe(204);
    expect(await q(`select is_admin, active from people where id = $1`, [w.tl.id])).toEqual([{ is_admin: false, active: false }]);
    expect(audit.byAction("remove")[0]?.meta).toEqual({ fields: ["active", "isAdmin", "email", "authUserId"], feedCount: 0 });

    const before = await digest();
    const auditRows = audit.entries.length;
    const reactivated = await app.inject({ method: "PATCH", url: `/users/${w.tl.id}`, headers: { [HEADER]: "mt" }, payload: { active: true } });
    expect(reactivated.statusCode, "a removed person is not made active again").toBe(409);
    expect(codeOf(reactivated)).toBe("person.removed");
    expect(await q(`select is_admin, active from people where id = $1`, [w.tl.id])).toEqual([{ is_admin: false, active: false }]);
    expect(await digest(), "the refused reactivation changes nothing").toEqual(before);
    expect(audit.entries, "the refused reactivation writes no audit row").toHaveLength(auditRows);
    const refused = await call(app, "mt", "DELETE", `/users/${w.mt.id}`);
    expect(refused.statusCode, "the removed person is no admin, so MT is still the last one").toBe(409);
    expect(codeOf(refused)).toBe("people.last-admin");
  });

  it("refuses to remove the last admin and lets an admin remove herself when another admin exists", async () => {
    const w = await buildWorld();
    const { app } = await start(w);
    const before = await digest();
    const refused = await call(app, "mt", "DELETE", `/users/${w.mt.id}`);
    expect(refused.statusCode).toBe(409);
    expect(codeOf(refused)).toBe("people.last-admin");
    expect(await digest()).toEqual(before);

    await q(`update people set is_admin = true where id = $1`, [w.np.id]);
    expect((await call(app, "mt", "DELETE", `/users/${w.mt.id}`)).statusCode).toBe(204);
    expect(await q(`select active, email, auth_user_id from people where id = $1`, [w.mt.id])).toEqual([
      { active: false, email: null, auth_user_id: null },
    ]);
  });

  it("sends the own-data export with no-store and only the caller's rows, records it, and fails closed", async () => {
    const w = await buildWorld();
    const { app, audit } = await start(w);
    await q(
      `insert into audit_log (practice_id, actor_person_id, action, entity_type, client_id)
       values ($1, $2, 'view', 'client', $3), ($1, $4, 'view', 'client', $3)`,
      [w.practiceId, w.np.id, w.client, w.mt.id],
    );
    const ok = await call(app, "np", "GET", "/me/export");
    expect(ok.statusCode).toBe(200);
    expect(ok.headers["cache-control"]).toBe("no-store");
    const data = JSON.parse(ok.body) as { person: { id: string }; auditEntries: Array<{ actorPersonId: string }> };
    expect(data.person.id).toBe(w.np.id);
    expect(data.auditEntries.map((e) => e.actorPersonId)).toEqual([w.np.id]);
    expect(audit.byAction("export")).toEqual([expect.objectContaining({ entityType: "person", entityId: w.np.id, actorPersonId: w.np.id })]);
    audit.failing = true;
    const failed = await call(app, "np", "GET", "/me/export");
    expect(failed.statusCode).toBe(500);
    expect(failed.body).not.toContain(w.np.id);
  });
});
