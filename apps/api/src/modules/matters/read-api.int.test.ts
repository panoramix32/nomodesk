// Integration tests of the read API (people, categories, templates, practice summary, register, client list, client
// card, matter page) on the worker schema, with fixtures written in SQL: practice scope and tenant isolation, the
// register's closing line, the empty client card, the note excerpt, fixed query counts (no N+1), audit rows and
// fail-closed reads, response contracts. Self-contained (src/ cannot import test/): its own pool on DATABASE_URL,
// which the integration setup points at the worker schema.
import {
  ClientCardResponse,
  ClientListResponse,
  CategoryListResponse,
  MatterPageResponse,
  NOTE_EXCERPT_MAX,
  PeopleListResponse,
  PracticeSummaryResponse,
  RegisterResponse,
  TemplateListResponse,
  TodayResponse,
} from "@nomodesk/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import pg from "pg";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AuditEntry, AuditRecorder } from "../../lib/audit.js";
import { loadClientCard } from "../clients/reads.js";
import { peopleRepo } from "../people/repo.js";
import { taxonomyRepo } from "../taxonomy/repo.js";
import { loadMatterPage, loadRegister } from "./reads.js";
import { mattersRepo } from "./repo.js";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
afterAll(async () => {
  await pool.end();
});

async function q<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  const { rows } = await pool.query(text, params);
  return rows as T[];
}
async function one(text: string, params: unknown[] = []): Promise<string> {
  const rows = await q<{ id: string }>(text, params);
  return (rows[0] as { id: string }).id;
}

class Recorder implements AuditRecorder {
  entries: AuditEntry[] = [];
  failing = false;
  async record(_db: unknown, entry: AuditEntry): Promise<void> {
    if (this.failing) throw new Error("audit insert failed (builder test)");
    this.entries.push(structuredClone(entry));
  }
}

const UNKNOWN = "99999999-9999-4999-8999-999999999999";
const PERSON_HEADER = "x-test-person";
// Long enough to be cut, with an astral emoji straddling the cut position (code units 168 and 169).
const LONG_NOTE = `${"α".repeat(NOTE_EXCERPT_MAX - 2)}😀${"β".repeat(40)}`;

interface World {
  practiceId: string;
  otherPracticeId: string;
  mt: string;
  np: string;
  ext: string;
  inactive: string;
  catCivil: string;
  catFamily: string;
  catArchived: string;
  template: string;
  anchor: string;
  vortyp: string;
  onlyArchived: string;
  noMatters: string;
  zeta: string;
  m1: string;
  m2: string;
  a1: string;
  a2: string;
  z1: string;
  chain: string;
  otherClient: string;
  otherMatter: string;
  otherCategory: string;
  otherTemplate: string;
  otherPerson: string;
}

async function person(practiceId: string, name: string, initials: string, kind = "user", extra: { admin?: boolean; active?: boolean; rate?: number } = {}) {
  return one(
    `insert into people (practice_id, kind, full_name, initials, role_title, email, default_rate_cents, is_admin, active)
     values ($1, $2, $3, $4, 'Δικηγόρος', $5, $6, $7, $8) returning id`,
    [practiceId, kind, name, initials, `${initials.toLowerCase()}@office.example.test`, extra.rate ?? 10000, extra.admin ?? false, extra.active ?? true],
  );
}
async function category(practiceId: string, name: string, group: string, sort: number, archived = false) {
  return one(
    `insert into categories (practice_id, name, group_name, sort_order, archived) values ($1, $2, $3, $4, $5) returning id`,
    [practiceId, name, group, sort, archived],
  );
}
async function client(practiceId: string, by: string, name: string, short: string | null, extra: { phone?: string; email?: string } = {}) {
  return one(
    `insert into clients (practice_id, name, short_name, type, city, contact_name, phone, email, dropbox_ref, client_since, name_search, created_by)
     values ($1, $2, $3, 'legal', 'Θεσσαλονίκη', 'Αντώνης Επαφής', $4, $5, 'Πελάτες/Δοκιμή', 2020, lower($2), $6) returning id`,
    [practiceId, name, short, extra.phone ?? null, extra.email ?? null, by],
  );
}
async function matter(
  practiceId: string,
  spec: { client: string; category: string; lead: string; code: string; title: string; status?: string; opened?: string; closed?: string | null; template?: string | null; rate?: number | null },
) {
  const [, year, seq] = /(\d{4})\/(\d+)$/.exec(spec.code) as RegExpExecArray;
  return one(
    `insert into matters (practice_id, client_id, code, year, seq, category_id, template_id, title, title_search, status, lead_person_id, counterparty, dropbox_ref, rate_cents, opened_on, closed_on, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, lower($8), $9, $10, null, 'Φάκελοι/Δοκιμή', $11, $12, $13, $10) returning id`,
    [practiceId, spec.client, spec.code, Number(year), Number(seq), spec.category, spec.template ?? null, spec.title, spec.status ?? "active", spec.lead, spec.rate ?? null, spec.opened ?? "2026-10-01", spec.closed ?? null],
  );
}
async function event(
  practiceId: string,
  spec: { matter: string; by: string; on: string; from?: string; to?: string; minutes?: number; note?: string | null; billable?: boolean; rate?: number; createdAt?: string },
) {
  return one(
    `insert into events (practice_id, matter_id, occurred_on, start_time, end_time, minutes, kind, note, author_person_id, billable, rate_cents, created_by, created_at)
     values ($1, $2, $3, $4, $5, $6, 'call', $7, $8, $9, $10, $8, coalesce($11::timestamptz, now())) returning id`,
    [practiceId, spec.matter, spec.on, spec.from ?? null, spec.to ?? null, spec.minutes ?? 0, spec.note === undefined ? "Σημείωση" : spec.note, spec.by, spec.billable ?? true, spec.rate ?? 10000, spec.createdAt ?? null],
  );
}
async function step(
  practiceId: string,
  spec: { matter: string; owner: string; title: string; due: string | null; chain?: string; position?: number; status?: string; deadline?: boolean },
) {
  const done = spec.status === "done";
  return one(
    `insert into actions (practice_id, matter_id, chain_id, position, title, owner_person_id, due_on, is_deadline, due_source, status, done_at, done_by, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $6) returning id`,
    [practiceId, spec.matter, spec.chain ?? null, spec.position ?? null, spec.title, spec.owner, spec.due, spec.deadline ?? false, spec.chain ? "template" : "manual", done ? "done" : "open", done ? new Date("2026-12-01T10:00:00Z") : null, done ? spec.owner : null],
  );
}

async function buildWorld(): Promise<World> {
  await q(`truncate table practices restart identity cascade`);
  const practiceId = await one(`insert into practices (name) values ('Γραφείο Α') returning id`);
  const otherPracticeId = await one(`insert into practices (name) values ('Γραφείο Β') returning id`);

  const mt = await person(practiceId, "Μαρία Θεοδωρίδου", "ΜΘ", "user", { admin: true, rate: 15000 });
  const np = await person(practiceId, "Νίκος Παπαδάκης", "ΝΠ", "user", { rate: 11000 });
  const ext = await person(practiceId, "Χρυσούλα Δαμιανίδου", "ΧΔ", "external", { rate: 0 });
  const inactive = await person(practiceId, "Άγγελος Ανενεργός", "ΑΑ", "user", { active: false });

  const catCivil = await category(practiceId, "Ενοχικό", "Αστικό δίκαιο", 1);
  const catFamily = await category(practiceId, "Κληρονομικό", "Αστικό δίκαιο", 2);
  const catArchived = await category(practiceId, "Παλαιό", "Άλλο", 3, true);

  const template = await one(
    `insert into templates (practice_id, category_id, name, sort_order) values ($1, $2, 'Αποδοχή κληρονομιάς', 1) returning id`,
    [practiceId, catFamily],
  );
  const anchor = await one(
    `insert into template_anchors (practice_id, template_id, label, sort_order) values ($1, $2, 'Ημερομηνία θανάτου', 1) returning id`,
    [practiceId, template],
  );
  await q(
    `insert into template_steps (practice_id, template_id, position, title, anchor_id, offset_value, offset_unit, owner_mode, is_deadline)
     values ($1, $2, 2, 'Δήλωση φόρου', $3, 6, 'months', 'lead', true), ($1, $2, 1, 'Πιστοποιητικό', null, 3, 'days', 'lead', false)`,
    [practiceId, template, anchor],
  );
  await q(`insert into templates (practice_id, category_id, name, sort_order, archived) values ($1, $2, 'Αρχειοθετημένο', 2, true)`, [practiceId, catFamily]);

  const vortyp = await client(practiceId, mt, "ΒΟΡΤΥΠ Α.Ε.", "ΒΟΡΤΥΠ", { phone: "2310000001", email: "info@vortyp.example.test" });
  const zeta = await client(practiceId, mt, "Ζήτα Ο.Ε.", "ΖΗΤΑ");
  const onlyArchived = await client(practiceId, mt, "Ευστάθιος Τσολάκης", null);
  const noMatters = await client(practiceId, mt, "Ωμέγα Νέος", null);

  const m1 = await matter(practiceId, { client: vortyp, category: catCivil, lead: mt, code: "Φ-2026/041", title: "Αγωγή αποζημίωσης", opened: "2026-09-01" });
  const m2 = await matter(practiceId, { client: vortyp, category: catFamily, lead: mt, code: "Φ-2026/057", title: "Αποδοχή κληρονομιάς", opened: "2026-11-01", template });
  const a1 = await matter(practiceId, { client: vortyp, category: catCivil, lead: mt, code: "Φ-2025/112", title: "Παλαιά υπόθεση", status: "archived", opened: "2025-02-01", closed: "2026-06-30" });
  const a2 = await matter(practiceId, { client: vortyp, category: catArchived, lead: mt, code: "Φ-2024/088", title: "Πολύ παλαιά", status: "archived", opened: "2024-01-10", closed: "2024-07-10" });
  const z1 = await matter(practiceId, { client: zeta, category: catArchived, lead: np, code: "Φ-2026/003", title: "Ζήτα σύμβαση", opened: "2026-01-15" });
  await matter(practiceId, { client: onlyArchived, category: catCivil, lead: np, code: "Φ-2023/010", title: "Τσολάκης", status: "archived", opened: "2023-01-01", closed: "2023-12-31" });

  // NP is not among the people of m2; MT leads it with the external associate.
  await q(`insert into matter_people (practice_id, matter_id, person_id) values ($1, $2, $3), ($1, $2, $4), ($1, $5, $3)`, [practiceId, m2, mt, ext, m1]);
  await q(`insert into matter_anchor_dates (practice_id, matter_id, label, value_on) values ($1, $2, 'Ημερομηνία θανάτου', '2026-10-20'), ($1, $2, 'Άλλη ημερομηνία', null)`, [practiceId, m2]);

  // m1: 3 entries, the latest on 14/12 at 11:00; one non-billable.
  await event(practiceId, { matter: m1, by: mt, on: "2026-12-10", from: "09:00", to: "10:30", minutes: 90, rate: 15000, note: "Παλαιότερη" });
  await event(practiceId, { matter: m1, by: np, on: "2026-12-14", from: "08:00", to: "08:45", minutes: 45, rate: 11000, note: "Πρωινή" });
  await event(practiceId, { matter: m1, by: mt, on: "2026-12-14", from: "11:00", to: "11:20", minutes: 20, rate: 15000, note: LONG_NOTE });
  await event(practiceId, { matter: m1, by: ext, on: "2026-12-12", minutes: 30, billable: false, rate: 0, note: null });
  // m2: one entry without a time.
  await event(practiceId, { matter: m2, by: ext, on: "2026-12-13", minutes: 0, billable: false, rate: 0, note: "Κλήση συνεργάτιδας" });
  // a1 (archived): an old entry.
  await event(practiceId, { matter: a1, by: mt, on: "2026-06-29", minutes: 15, rate: 15000, note: "Κλείσιμο" });

  const chain = await one(`insert into chains (practice_id, matter_id, name, template_id, version) values ($1, $2, 'Αποδοχή κληρονομιάς', $3, 2) returning id`, [practiceId, m2, template]);
  await step(practiceId, { matter: m2, owner: mt, title: "Βήμα 2", due: "2026-12-20", chain, position: 2 });
  await step(practiceId, { matter: m2, owner: mt, title: "Βήμα 1", due: "2026-12-01", chain, position: 1, status: "done" });
  await step(practiceId, { matter: m2, owner: np, title: "Βήμα 3", due: null, chain, position: 3 });
  await step(practiceId, { matter: m2, owner: np, title: "Μεμονωμένο σήμερα", due: "2026-12-14" });
  await step(practiceId, { matter: m2, owner: np, title: "Μεμονωμένο ολοκληρωμένο", due: "2026-11-01", status: "done" });
  await step(practiceId, { matter: m1, owner: np, title: "Εκπρόθεσμο", due: "2026-12-11", deadline: true });
  await step(practiceId, { matter: m1, owner: mt, title: "Αργότερα", due: "2027-01-10" });

  const otherBy = await person(otherPracticeId, "Ξένος Χρήστης", "ΞΧ");
  const otherCategory = await category(otherPracticeId, "Ξένη κατηγορία", "Ξένο", 1);
  const otherTemplate = await one(`insert into templates (practice_id, category_id, name) values ($1, $2, 'Ξένο πρότυπο') returning id`, [otherPracticeId, otherCategory]);
  const otherClient = await client(otherPracticeId, otherBy, "Ξένος Πελάτης", "ΞΕΝΟΣ");
  const otherMatter = await matter(otherPracticeId, { client: otherClient, category: otherCategory, lead: otherBy, code: "Φ-2026/041", title: "Ξένος φάκελος" });
  await event(otherPracticeId, { matter: otherMatter, by: otherBy, on: "2026-12-14", minutes: 60, note: "Ξένη σημείωση" });
  await step(otherPracticeId, { matter: otherMatter, owner: otherBy, title: "Ξένο βήμα", due: "2026-12-02" });

  return {
    practiceId, otherPracticeId, mt, np, ext, inactive, catCivil, catFamily, catArchived, template, anchor, vortyp, onlyArchived,
    noMatters, zeta, m1, m2, a1, a2, z1, chain, otherClient, otherMatter, otherCategory, otherTemplate, otherPerson: otherBy,
  };
}

let w: World;
let app: FastifyInstance | null = null;
let audit: Recorder;

beforeEach(async () => {
  w = await buildWorld();
});
afterEach(async () => {
  await app?.close();
  app = null;
});

async function api(): Promise<FastifyInstance> {
  audit = new Recorder();
  const fixtures: Record<string, { personId: string; practiceId: string; isAdmin: boolean }> = {
    mt: { personId: w.mt, practiceId: w.practiceId, isAdmin: true },
    np: { personId: w.np, practiceId: w.practiceId, isAdmin: false },
    other: { personId: w.otherPerson, practiceId: w.otherPracticeId, isAdmin: true },
  };
  app = await buildApp({
    config: { LOG_LEVEL: "silent" },
    audit,
    sessionResolver: async (request: FastifyRequest) => {
      const name = request.headers[PERSON_HEADER];
      const f = typeof name === "string" ? fixtures[name] : undefined;
      return f ? { ...f, authUserId: `auth-${f.personId}` } : null;
    },
  });
  await app.ready();
  return app;
}

async function get(url: string, as = "np", remoteAddress?: string) {
  const res = await (app as FastifyInstance).inject({ method: "GET", url, headers: { [PERSON_HEADER]: as }, ...(remoteAddress ? { remoteAddress } : {}) });
  return res;
}

/** Counts the statements the app's pool runs while `fn` runs. */
async function countQueries(fn: () => Promise<unknown>): Promise<number> {
  const client = (app as FastifyInstance).db.$client;
  const original = client.query.bind(client);
  let n = 0;
  (client as unknown as { query: unknown }).query = (...args: unknown[]) => {
    n += 1;
    return (original as (...a: unknown[]) => unknown)(...args);
  };
  try {
    await fn();
  } finally {
    (client as unknown as { query: unknown }).query = original;
  }
  return n;
}

describe("GET /register", () => {
  it("groups the active matters by client, counts archived ones and lists clients without an active matter", async () => {
    await api();
    const res = await get("/register");
    expect(res.statusCode).toBe(200);
    const body = RegisterResponse.parse(res.json());
    expect(body.groupBy).toBe("client");
    expect(body.categoryId).toBeNull();
    expect(body.totalActive).toBe(3);
    expect(body.groups.map((g) => g.name)).toEqual(["ΒΟΡΤΥΠ Α.Ε.", "Ζήτα Ο.Ε."]);
    const vortyp = body.groups[0]!;
    expect(vortyp).toMatchObject({ id: w.vortyp, subtitle: "ΒΟΡΤΥΠ", archivedCount: 2 });
    expect(vortyp.matters.map((m) => m.code)).toEqual(["Φ-2026/041", "Φ-2026/057"]);
    const line = vortyp.matters[0]!;
    expect(line).toMatchObject({ categoryName: "Ενοχικό", lastEventOn: "2026-12-14", clientShortName: "ΒΟΡΤΥΠ" });
    expect(line.nextStep).toMatchObject({ title: "Εκπρόθεσμο", dueOn: "2026-12-11", isDeadline: true, ownerName: "Νίκος Παπαδάκης", matterCode: "Φ-2026/041" });
    // Φ-2026/057: the done chain step and the undated one are skipped; the standalone step of today is next.
    expect(vortyp.matters[1]!.nextStep).toMatchObject({ title: "Μεμονωμένο σήμερα", dueOn: "2026-12-14" });
    expect(body.clientsWithoutActiveMatter.map((c) => c.name)).toEqual(["Ευστάθιος Τσολάκης", "Ωμέγα Νέος"]);
  });

  it("indexes the categories with unfiltered counts, keeping an archived category that still holds an active matter", async () => {
    await api();
    const body = RegisterResponse.parse((await get(`/register?categoryId=${w.catCivil}`)).json());
    expect(body.categoryId).toBe(w.catCivil);
    expect(body.groups.flatMap((g) => g.matters.map((m) => m.code))).toEqual(["Φ-2026/041"]);
    expect(body.totalActive).toBe(3);
    expect(body.categoryIndex).toEqual([
      { categoryId: w.catCivil, name: "Ενοχικό", groupName: "Αστικό δίκαιο", count: 1 },
      { categoryId: w.catFamily, name: "Κληρονομικό", groupName: "Αστικό δίκαιο", count: 1 },
      { categoryId: w.catArchived, name: "Παλαιό", groupName: "Άλλο", count: 1 },
    ]);
    expect(body.clientsWithoutActiveMatter).toHaveLength(2);
  });

  it("groups by category in index order and shows the client on each line", async () => {
    await api();
    const body = RegisterResponse.parse((await get("/register?groupBy=category")).json());
    expect(body.groups.map((g) => [g.name, g.subtitle, g.archivedCount])).toEqual([
      ["Ενοχικό", "Αστικό δίκαιο", 0],
      ["Κληρονομικό", "Αστικό δίκαιο", 0],
      ["Παλαιό", "Άλλο", 0],
    ]);
    expect(body.groups[2]!.matters[0]).toMatchObject({ code: "Φ-2026/003", clientName: "Ζήτα Ο.Ε." });
  });

  it("answers 404 for a category of another practice and 400 for an unknown grouping", async () => {
    await api();
    expect((await get(`/register?categoryId=${w.otherCategory}`)).statusCode).toBe(404);
    expect((await get(`/register?categoryId=${UNKNOWN}`)).statusCode).toBe(404);
    expect((await get("/register?groupBy=owner")).statusCode).toBe(400);
  });

  it("records one view row with the number of lines and nothing else", async () => {
    await api();
    await get("/register", "np", "198.51.100.7");
    expect(audit.entries).toHaveLength(1);
    expect(audit.entries[0]).toMatchObject({
      practiceId: w.practiceId,
      actorPersonId: w.np,
      action: "view",
      entityType: "register",
      ip: "198.51.100.7",
      meta: { count: 3 },
    });
    expect(audit.entries[0]!.requestId).toBeTruthy();
  });

  it("is built from a fixed number of queries whatever the number of matters", async () => {
    await api();
    const before = await countQueries(() => get("/register"));
    for (let n = 100; n < 112; n += 1) {
      const m = await matter(w.practiceId, { client: w.zeta, category: w.catCivil, lead: w.mt, code: `Φ-2026/${n}`, title: `Φάκελος ${n}` });
      await event(w.practiceId, { matter: m, by: w.mt, on: "2026-12-01", minutes: 10 });
      await step(w.practiceId, { matter: m, owner: w.mt, title: "Βήμα", due: "2026-12-30" });
    }
    const after = await countQueries(() => get("/register"));
    expect(after).toBe(before);
    // matters, clients, categories, last entries, next steps, due counts
    expect(before).toBe(6);
  });

  it("carries the business date, the office's due counts and the kind and author of each line's latest entry", async () => {
    await api();
    // An overdue step on an archived matter and a done overdue step count nowhere.
    await step(w.practiceId, { matter: w.a1, owner: w.np, title: "Σε αρχειοθετημένο", due: "2026-12-01" });
    await step(w.practiceId, { matter: w.m1, owner: w.np, title: "Ολοκληρωμένο", due: "2026-12-02", status: "done" });
    for (const url of ["/register", `/register?categoryId=${w.catArchived}`]) {
      const body = RegisterResponse.parse((await get(url)).json());
      expect(body.businessDate, url).toBe("2026-12-14");
      expect(body.dueCounts, url).toEqual({ overdue: 1, today: 1 });
    }
    const lines = RegisterResponse.parse((await get("/register")).json()).groups.flatMap((g) => g.matters);
    expect(lines.find((l) => l.code === "Φ-2026/041")).toMatchObject({
      lastEventOn: "2026-12-14", lastEventKind: "call", lastEventAuthorName: "Μαρία Θεοδωρίδου", lastEventAuthorInitials: "ΜΘ",
    });
    expect(lines.find((l) => l.code === "Φ-2026/003")).toMatchObject({
      lastEventOn: null, lastEventKind: null, lastEventAuthorName: null, lastEventAuthorInitials: null,
    });
  });

  it("answers zeros and empty lists for a practice without any data", async () => {
    await api();
    await q(`delete from events where practice_id = $1`, [w.otherPracticeId]);
    await q(`delete from actions where practice_id = $1`, [w.otherPracticeId]);
    await q(`delete from matters where practice_id = $1`, [w.otherPracticeId]);
    await q(`delete from clients where practice_id = $1`, [w.otherPracticeId]);
    const body = RegisterResponse.parse((await get("/register", "other")).json());
    expect(body).toMatchObject({ businessDate: "2026-12-14", dueCounts: { overdue: 0, today: 0 }, groups: [], clientsWithoutActiveMatter: [], totalActive: 0 });
  });

  it("numbers a chain step as position of chain length, the length being the highest position when the chain is partial", async () => {
    await api();
    // The chain of Φ-2026/057 holds positions 1 (done), 2 and 3; a step at position 9 due before the others becomes next.
    await step(w.practiceId, { matter: w.m2, owner: w.mt, title: "Βήμα 9", due: "2026-12-13", chain: w.chain, position: 9 });
    const lines = RegisterResponse.parse((await get("/register")).json()).groups.flatMap((g) => g.matters);
    expect(lines.find((l) => l.code === "Φ-2026/057")?.nextStep).toMatchObject({ title: "Βήμα 9", chainPosition: 9, chainLength: 9 });
    expect(lines.find((l) => l.code === "Φ-2026/041")?.nextStep).toMatchObject({ chainPosition: null, chainLength: null });
  });

  it("counts every step of the chain, done and open, when the positions have no gap", async () => {
    await api();
    await q(`update actions set due_on = '2026-12-13' where chain_id = $1 and position = 2`, [w.chain]);
    const lines = RegisterResponse.parse((await get("/register")).json()).groups.flatMap((g) => g.matters);
    expect(lines.find((l) => l.code === "Φ-2026/057")?.nextStep).toMatchObject({ title: "Βήμα 2", chainPosition: 2, chainLength: 3 });
  });
});

describe("GET /clients/:clientId", () => {
  it("returns the card: active and archived matters, last entries with a note excerpt, next steps", async () => {
    await api();
    const res = await get(`/clients/${w.vortyp}`);
    expect(res.statusCode).toBe(200);
    const body = ClientCardResponse.parse(res.json());
    expect(body.client).toMatchObject({ id: w.vortyp, name: "ΒΟΡΤΥΠ Α.Ε.", phone: "2310000001", contactName: "Αντώνης Επαφής", clientSince: 2020 });
    // Φ-2026/041 has an overdue step, Φ-2026/057 one due today: urgent first, whatever the opening dates.
    expect(body.activeMatters.map((m) => m.code)).toEqual(["Φ-2026/041", "Φ-2026/057"]);
    expect(body.archivedMatters.map((m) => [m.code, m.closedOn])).toEqual([
      ["Φ-2025/112", "2026-06-30"],
      ["Φ-2024/088", "2024-07-10"],
    ]);
    const m041 = body.activeMatters[0]!;
    expect(m041.lastEvent).toMatchObject({ occurredOn: "2026-12-14", startTime: "11:00", endTime: "11:20", authorName: "Μαρία Θεοδωρίδου", clientName: "ΒΟΡΤΥΠ Α.Ε.", matterCode: "Φ-2026/041" });
    const note = m041.lastEvent!.note;
    expect([...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(note)]).toHaveLength(NOTE_EXCERPT_MAX);
    expect(note.endsWith("…")).toBe(true);
    expect(note).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
    expect(m041.nextStep).toMatchObject({ title: "Εκπρόθεσμο", dueOn: "2026-12-11" });
    expect(body.activeMatters[1]!.lastEvent).toMatchObject({ note: "Κλήση συνεργάτιδας", startTime: null });
    expect(body.archivedMatters[0]!.nextStep).toBeNull();
    expect(body.archivedMatters[0]!.lastEvent).toMatchObject({ occurredOn: "2026-06-29" });
    expect(body.archivedMatters[1]!.lastEvent).toBeNull();
    expect(body.lastEvent).toMatchObject({ matterCode: "Φ-2026/041", occurredOn: "2026-12-14", startTime: "11:00" });
    expect(body.nextStep).toMatchObject({ title: "Εκπρόθεσμο", ownerName: "Νίκος Παπαδάκης" });
  });

  it("carries the business date and the full name of every lead, also an inactive one", async () => {
    await api();
    await matter(w.practiceId, { client: w.vortyp, category: w.catCivil, lead: w.inactive, code: "Φ-2026/090", title: "Ανενεργός επικεφαλής", opened: "2026-12-01" });
    const body = ClientCardResponse.parse((await get(`/clients/${w.vortyp}`)).json());
    expect(body.businessDate).toBe("2026-12-14");
    expect(body.activeMatters.map((m) => [m.code, m.leadName])).toEqual([
      ["Φ-2026/041", "Μαρία Θεοδωρίδου"],
      ["Φ-2026/057", "Μαρία Θεοδωρίδου"],
      ["Φ-2026/090", "Άγγελος Ανενεργός"],
    ]);
    expect(body.archivedMatters.every((m) => m.leadName === "Μαρία Θεοδωρίδου")).toBe(true);
  });

  it("returns an empty card for a client without matters and lists only-archived ones in the ledger", async () => {
    await api();
    const empty = ClientCardResponse.parse((await get(`/clients/${w.noMatters}`)).json());
    expect(empty).toMatchObject({ activeMatters: [], archivedMatters: [], lastEvent: null, nextStep: null });
    const archivedOnly = ClientCardResponse.parse((await get(`/clients/${w.onlyArchived}`)).json());
    expect(archivedOnly.activeMatters).toEqual([]);
    expect(archivedOnly.archivedMatters.map((m) => m.code)).toEqual(["Φ-2023/010"]);
  });

  it("answers 404 for an unknown client and for a client of another practice, without an audit row", async () => {
    await api();
    for (const id of [UNKNOWN, w.otherClient]) {
      const res = await get(`/clients/${id}`);
      expect(res.statusCode, id).toBe(404);
      expect(res.headers["content-type"]).toContain("application/problem+json");
      expect(res.body).not.toContain("Ξένος");
    }
    expect((await get("/clients/not-a-uuid")).statusCode).toBe(400);
    expect(audit.entries).toHaveLength(0);
  });

  it("records one read row with the client id and counts only, and fails closed when the recorder fails", async () => {
    await api();
    await get(`/clients/${w.vortyp}`, "np", "203.0.113.9");
    expect(audit.entries).toHaveLength(1);
    const row = audit.entries[0]!;
    expect(row).toMatchObject({
      practiceId: w.practiceId,
      actorPersonId: w.np,
      action: "read",
      entityType: "client",
      entityId: w.vortyp,
      clientId: w.vortyp,
      ip: "203.0.113.9",
      meta: { activeMatterCount: 2, archivedMatterCount: 2 },
    });
    expect(row.matterId ?? null).toBeNull();

    audit.failing = true;
    const res = await get(`/clients/${w.vortyp}`);
    expect(res.statusCode).toBe(500);
    expect(res.headers["content-type"]).toContain("application/problem+json");
    for (const secret of ["ΒΟΡΤΥΠ", "2310000001", "info@vortyp"]) expect(res.body).not.toContain(secret);
  });

  it("is built from a fixed number of queries whatever the number of matters", async () => {
    await api();
    const before = await countQueries(() => get(`/clients/${w.vortyp}`));
    for (let n = 200; n < 210; n += 1) {
      const m = await matter(w.practiceId, { client: w.vortyp, category: w.catCivil, lead: w.mt, code: `Φ-2026/${n}`, title: `Φάκελος ${n}` });
      await event(w.practiceId, { matter: m, by: w.mt, on: "2026-12-01", minutes: 10 });
      await step(w.practiceId, { matter: m, owner: w.mt, title: "Βήμα", due: "2026-12-30" });
    }
    const after = await countQueries(() => get(`/clients/${w.vortyp}`));
    expect(after).toBe(before);
    expect(before).toBe(4);
  });
});

describe("GET /matters/:matterId", () => {
  it("returns the page to a user who is not among its people: header, client, people, named dates, chains, steps, time", async () => {
    await api();
    const res = await get(`/matters/${w.m2}`);
    expect(res.statusCode).toBe(200);
    const body = MatterPageResponse.parse(res.json());
    expect(body.matter).toMatchObject({ code: "Φ-2026/057", year: 2026, seq: 57, status: "active", categoryName: "Κληρονομικό", templateName: "Αποδοχή κληρονομιάς", templateId: w.template, closedOn: null });
    expect(body.client).toEqual({ id: w.vortyp, name: "ΒΟΡΤΥΠ Α.Ε.", shortName: "ΒΟΡΤΥΠ", dropboxRef: "Πελάτες/Δοκιμή" });
    expect(body.people.map((p) => [p.fullName, p.kind, p.isLead])).toEqual([
      ["Μαρία Θεοδωρίδου", "user", true],
      ["Χρυσούλα Δαμιανίδου", "external", false],
    ]);
    expect(body.anchorDates).toEqual([
      { label: "Ημερομηνία θανάτου", valueOn: "2026-10-20" },
      { label: "Άλλη ημερομηνία", valueOn: null },
    ]);
    expect(body.chains).toHaveLength(1);
    expect(body.chains[0]).toMatchObject({ id: w.chain, name: "Αποδοχή κληρονομιάς", version: 2, templateId: w.template });
    expect(body.chains[0]!.steps.map((s) => [s.position, s.title, s.status])).toEqual([
      [1, "Βήμα 1", "done"],
      [2, "Βήμα 2", "open"],
      [3, "Βήμα 3", "open"],
    ]);
    expect(body.chains[0]!.steps[0]!.doneAt).toBe("2026-12-01T10:00:00.000Z");
    expect(body.standaloneSteps.map((s) => [s.title, s.status])).toEqual([
      ["Μεμονωμένο σήμερα", "open"],
      ["Μεμονωμένο ολοκληρωμένο", "done"],
    ]);
    expect(body.time).toEqual({ billableMinutes: 0, nonBillableMinutes: 0, billableAmountCents: 0, eventCount: 1 });
  });

  it("sums billable minutes and amounts (round half up per entry) and counts every entry", async () => {
    await api();
    const body = MatterPageResponse.parse((await get(`/matters/${w.m1}`)).json());
    // 90′ × 150 € + 45′ × 110 € + 20′ × 150 €; the external associate's 30′ are non-billable.
    expect(body.time).toEqual({
      billableMinutes: 155,
      nonBillableMinutes: 30,
      billableAmountCents: 22500 + 8250 + 5000,
      eventCount: 4,
    });
    expect(body.people.map((p) => p.fullName)).toEqual(["Μαρία Θεοδωρίδου"]);
    expect(body.anchorDates).toEqual([]);
    expect(body.chains).toEqual([]);
  });

  it("returns an archived matter with its closing date", async () => {
    await api();
    const body = MatterPageResponse.parse((await get(`/matters/${w.a1}`)).json());
    expect(body.matter).toMatchObject({ status: "archived", closedOn: "2026-06-30" });
    expect(body.time.eventCount).toBe(1);
  });

  it("answers 404 for an unknown matter and for a matter of another practice, without an audit row", async () => {
    await api();
    for (const id of [UNKNOWN, w.otherMatter]) {
      const res = await get(`/matters/${id}`);
      expect(res.statusCode, id).toBe(404);
      expect(res.body).not.toContain("Ξένος");
    }
    expect(audit.entries).toHaveLength(0);
  });

  it("records one read row with the client and matter ids", async () => {
    await api();
    await get(`/matters/${w.m1}`);
    expect(audit.entries).toEqual([
      expect.objectContaining({ action: "read", entityType: "matter", entityId: w.m1, clientId: w.vortyp, matterId: w.m1, actorPersonId: w.np }),
    ]);
    expect(JSON.stringify(audit.entries[0]!.meta ?? {})).not.toContain("Αγωγή");
  });

  it("fails closed when the recorder fails", async () => {
    await api();
    audit.failing = true;
    const res = await get(`/matters/${w.m1}`);
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain("Αγωγή αποζημίωσης");
  });
});

describe("GET /clients, /people, /categories, /templates, /practice/summary", () => {
  it("lists every client of the practice by name with matter counts", async () => {
    await api();
    const body = ClientListResponse.parse((await get("/clients")).json());
    expect(body.clients.map((c) => [c.name, c.activeMatterCount, c.archivedMatterCount])).toEqual([
      ["ΒΟΡΤΥΠ Α.Ε.", 2, 2],
      ["Ευστάθιος Τσολάκης", 0, 1],
      ["Ζήτα Ο.Ε.", 1, 0],
      ["Ωμέγα Νέος", 0, 0],
    ]);
    expect(audit.entries).toEqual([expect.objectContaining({ action: "view", entityType: "clients", meta: { count: 4 } })]);
  });

  it("lists active users first, then external associates, never inactive people or another practice's", async () => {
    await api();
    const body = PeopleListResponse.parse((await get("/people")).json());
    expect(body.people.map((p) => [p.fullName, p.kind])).toEqual([
      ["Μαρία Θεοδωρίδου", "user"],
      ["Νίκος Παπαδάκης", "user"],
      ["Χρυσούλα Δαμιανίδου", "external"],
    ]);
    expect(body.people[0]).toMatchObject({ isAdmin: true, defaultRateCents: 15000, active: true });
    expect(audit.entries).toEqual([expect.objectContaining({ action: "view", entityType: "people", meta: { count: 3 } })]);
  });

  it("lists active categories in order, without an audit row", async () => {
    await api();
    const body = CategoryListResponse.parse((await get("/categories")).json());
    expect(body.categories.map((c) => c.name)).toEqual(["Ενοχικό", "Κληρονομικό"]);
    expect(audit.entries).toHaveLength(0);
  });

  it("lists active templates with named dates and steps, optionally of one category", async () => {
    await api();
    const body = TemplateListResponse.parse((await get("/templates")).json());
    expect(body.templates.map((t) => t.name)).toEqual(["Αποδοχή κληρονομιάς"]);
    const t = body.templates[0]!;
    expect(t).toMatchObject({ categoryId: w.catFamily, reviewedAt: null, archived: false });
    expect(t.anchors).toEqual([{ id: w.anchor, label: "Ημερομηνία θανάτου", sortOrder: 1 }]);
    expect(t.steps.map((s) => [s.position, s.title, s.anchorLabel, s.offsetValue, s.offsetUnit, s.isDeadline])).toEqual([
      [1, "Πιστοποιητικό", null, 3, "days", false],
      [2, "Δήλωση φόρου", "Ημερομηνία θανάτου", 6, "months", true],
    ]);
    expect(TemplateListResponse.parse((await get(`/templates?categoryId=${w.catCivil}`)).json()).templates).toEqual([]);
    expect((await get(`/templates?categoryId=${w.otherCategory}`)).statusCode).toBe(404);
  });

  it("summarises the practice for the ready screen", async () => {
    await api();
    const body = PracticeSummaryResponse.parse((await get("/practice/summary")).json());
    expect(body.practice).toMatchObject({ id: w.practiceId, name: "Γραφείο Α", timezone: "Europe/Athens" });
    expect(body.counts).toEqual({ categories: 2, templates: 1, matters: 6, clients: 4, activeMatters: 3, archivedMatters: 3 });
    expect(body.categoryNames).toEqual(["Ενοχικό", "Κληρονομικό"]);
    expect(body.templateNames).toEqual(["Αποδοχή κληρονομιάς"]);
    expect(audit.entries).toHaveLength(0);
  });

  it("lists the category and template names in the order of their own lists, in one query", async () => {
    await api();
    // A second active template in the first category and one more in the second: the lists decide the order.
    await q(`insert into templates (practice_id, category_id, name, sort_order) values ($1, $2, 'Αγωγή', 5), ($1, $3, 'Αλλαγή', 0)`, [w.practiceId, w.catCivil, w.catFamily]);
    const categories = CategoryListResponse.parse((await get("/categories")).json()).categories.map((c) => c.name);
    const templates = TemplateListResponse.parse((await get("/templates")).json()).templates.map((t) => t.name);
    let body: PracticeSummaryResponse | undefined;
    const queries = await countQueries(async () => {
      body = PracticeSummaryResponse.parse((await get("/practice/summary")).json());
    });
    expect(queries).toBe(1);
    expect(body!.categoryNames).toEqual(categories);
    expect(body!.templateNames).toEqual(templates);
    expect(body!.templateNames).toEqual(["Αγωγή", "Αλλαγή", "Αποδοχή κληρονομιάς"]);
    expect(body!.counts.templates).toBe(3);
  });

  it("answers 401 on every read route without a session", async () => {
    await api();
    for (const url of ["/register", "/clients", `/clients/${w.vortyp}`, `/matters/${w.m1}`, "/people", "/categories", "/templates", "/practice/summary"]) {
      const res = await (app as FastifyInstance).inject({ method: "GET", url });
      expect(res.statusCode, url).toBe(401);
    }
  });

  it("shows another practice only its own data", async () => {
    await api();
    const register = RegisterResponse.parse((await get("/register", "other")).json());
    expect(register.groups.map((g) => g.name)).toEqual(["Ξένος Πελάτης"]);
    expect(register.clientsWithoutActiveMatter).toEqual([]);
    expect(register.totalActive).toBe(1);
    const clients = ClientListResponse.parse((await get("/clients", "other")).json());
    expect(clients.clients.map((c) => c.name)).toEqual(["Ξένος Πελάτης"]);
    const people = PeopleListResponse.parse((await get("/people", "other")).json());
    expect(people.people.map((p) => p.fullName)).toEqual(["Ξένος Χρήστης"]);
    const summary = PracticeSummaryResponse.parse((await get("/practice/summary", "other")).json());
    expect(summary.counts).toEqual({ categories: 1, templates: 1, matters: 1, clients: 1, activeMatters: 1, archivedMatters: 0 });
    expect(summary.categoryNames).toEqual(["Ξένη κατηγορία"]);
    expect(summary.templateNames).toEqual(["Ξένο πρότυπο"]);
    expect(register.dueCounts).toEqual({ overdue: 1, today: 0 });
    for (const url of [`/clients/${w.vortyp}`, `/matters/${w.m1}`]) expect((await get(url, "other")).statusCode, url).toBe(404);
  });
});

describe("GET /today, chain length", () => {
  it("gives a chain step due today its chain length and a standalone step null, with the counts of the register", async () => {
    await api();
    await step(w.practiceId, { matter: w.m2, owner: w.mt, title: "Βήμα 9 σήμερα", due: "2026-12-14", chain: w.chain, position: 9 });
    const today = TodayResponse.parse((await get("/today")).json());
    expect(today.today.find((s) => s.title === "Βήμα 9 σήμερα")).toMatchObject({ position: 9, chainLength: 9 });
    expect(today.today.find((s) => s.title === "Μεμονωμένο σήμερα")).toMatchObject({ position: null, chainLength: null });
    const register = RegisterResponse.parse((await get("/register")).json());
    expect(register.dueCounts).toEqual({ overdue: today.overdue.length, today: today.today.length });
  });
});

describe("repositories", () => {
  it("find by id within the practice only", async () => {
    await api();
    const db = (app as FastifyInstance).db;
    expect((await mattersRepo.getById(db, w.practiceId, w.m1))?.code).toBe("Φ-2026/041");
    expect(await mattersRepo.getById(db, w.otherPracticeId, w.m1)).toBeNull();
    expect((await peopleRepo.getById(db, w.practiceId, w.inactive))?.active).toBe(false);
    expect(await peopleRepo.getById(db, w.otherPracticeId, w.np)).toBeNull();
    expect((await peopleRepo.listActive(db, w.practiceId)).map((p) => p.id)).toEqual([w.mt, w.np, w.ext]);
  });

  it("assertActive returns an active matter, 409 for an archived one and 404 outside the practice", async () => {
    await api();
    const db = (app as FastifyInstance).db;
    expect((await mattersRepo.assertActive(db, w.practiceId, w.m1)).id).toBe(w.m1);
    await expect(mattersRepo.assertActive(db, w.practiceId, w.a1)).rejects.toMatchObject({ status: 409, code: "matter.archived" });
    await expect(mattersRepo.assertActive(db, w.otherPracticeId, w.m1)).rejects.toMatchObject({ status: 404, code: "not-found" });
  });

  it("getTemplate returns a template of the practice, archived or not, and 404 otherwise", async () => {
    await api();
    const db = (app as FastifyInstance).db;
    const template = await taxonomyRepo.getTemplate(db, w.practiceId, w.template);
    expect(template.steps).toHaveLength(2);
    expect(template.anchors.map((a) => a.label)).toEqual(["Ημερομηνία θανάτου"]);
    await expect(taxonomyRepo.getTemplate(db, w.practiceId, w.otherTemplate)).rejects.toMatchObject({ status: 404 });
    await expect(taxonomyRepo.getTemplate(db, w.practiceId, UNKNOWN)).rejects.toMatchObject({ status: 404 });
  });

  it("read models return null for records outside the practice", async () => {
    await api();
    const db = (app as FastifyInstance).db;
    expect(await loadClientCard(db, w.practiceId, w.otherClient, "2026-12-14")).toBeNull();
    expect(await loadMatterPage(db, w.practiceId, w.otherMatter)).toBeNull();
    await expect(loadRegister(db, w.practiceId, { groupBy: "client", categoryId: w.otherCategory }, "2026-12-14")).rejects.toMatchObject({ status: 404 });
  });
});
