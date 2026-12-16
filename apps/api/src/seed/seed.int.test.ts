// Integration tests of the demo seed on the worker schema: the relative-date split on several seed days (including a
// leap day and 31 December), reset keeping the audit trail and the practice, deterministic timeline times, matter
// codes and counters, and the refusals. Self-contained (src/ cannot import test/): direct SQL goes through its own pool
// on DATABASE_URL, which the integration setup points at the worker schema.
import pg from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createDb, type Db } from "../db/client.js";
import { runSeed, SeedRefusedError, type SeedOptions } from "./index.js";

const PASSWORD = "builder-seed-password-1";
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
const handle = createDb({ DATABASE_URL: process.env.DATABASE_URL });
const db: Db = handle.db;
afterAll(async () => {
  await pool.end();
  await handle.pool.end();
});

async function rows<T extends Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  return (await pool.query(text, params)).rows as T[];
}

async function emptyTables(): Promise<void> {
  const tables = await rows<{ name: string }>(
    "select tablename as name from pg_tables where schemaname = current_schema() and tablename <> '__drizzle_migrations'",
  );
  await pool.query(`truncate table ${tables.map((t) => `"${t.name}"`).join(", ")} restart identity cascade`);
}

const seed = (overrides: Partial<SeedOptions> = {}) =>
  runSeed(db, { today: "2026-12-14", password: PASSWORD, reset: false, demoMode: true, ...overrides });

beforeEach(emptyTables);

describe("the seeded steps", () => {
  it.each(["2026-12-14", "2027-02-03", "2027-12-31", "2028-02-29"])(
    "hold 2 overdue, 6 due today and 11 in the next four days when seeded on %s",
    async (today) => {
      await seed({ today });
      const [split] = await rows<{ overdue: string; due: string; upcoming: string }>(
        `select count(*) filter (where a.due_on < $1::date) as overdue,
                count(*) filter (where a.due_on = $1::date) as due,
                count(*) filter (where a.due_on > $1::date and a.due_on <= $1::date + 4) as upcoming
           from actions a join matters m on m.id = a.matter_id
          where a.status = 'open' and a.due_on is not null and m.status = 'active'`,
        [today],
      );
      expect(split).toEqual({ overdue: "2", due: "6", upcoming: "11" });
    },
  );

  it("sit in chains with their positions, three of them done in the six-step inheritance chain", async () => {
    await seed();
    const chain = await rows<{ position: number; status: string }>(
      `select a.position, a.status from actions a join matters m on m.id = a.matter_id
        where m.code = 'Φ-2026/033' order by a.position`,
    );
    expect(chain).toEqual([
      { position: 1, status: "done" }, { position: 2, status: "done" }, { position: 3, status: "done" },
      { position: 4, status: "open" }, { position: 5, status: "open" }, { position: 6, status: "open" },
    ]);
  });
});

describe("the seeded matters", () => {
  it("get codes from the year of their shifted opening date, with counters that match", async () => {
    await seed({ today: "2027-12-31" });
    const bad = await rows(`select code from matters where code <> 'Φ-' || extract(year from opened_on)::int || '/' || lpad(seq::text, 3, '0')`);
    expect(bad).toEqual([]);
    const mismatched = await rows(
      `select c.year from matter_counters c
         where c.last_seq <> (select max(m.seq) from matters m where m.practice_id = c.practice_id and m.year = c.year)`,
    );
    expect(mismatched).toEqual([]);
    const years = await rows<{ year: number }>("select year from matter_counters order by year");
    expect(years.length).toBeGreaterThan(1);
  });

  it("keep the prototype codes on the reference day and a 180 € rate on Φ-2026/045 only", async () => {
    await seed();
    const codes = await rows<{ code: string }>("select code from matters order by code");
    expect(codes).toHaveLength(18);
    expect(codes.map((c) => c.code)).toContain("Φ-2026/041");
    const overridden = await rows("select code, rate_cents from matters where rate_cents is not null");
    expect(overridden).toEqual([{ code: "Φ-2026/045", rate_cents: 18000 }]);
  });

  it("carry the date of death of the inheritance on its matter", async () => {
    await seed();
    const dates = await rows(`select m.code, d.label, d.value_on::text as value_on from matter_anchor_dates d join matters m on m.id = d.matter_id`);
    expect(dates).toEqual([{ code: "Φ-2026/033", label: "Ημερομηνία θανάτου", value_on: "2026-07-14" }]);
  });
});

describe("the seeded timeline", () => {
  it("is created in the order of its dates and start times, so newest-first lists are deterministic", async () => {
    await seed();
    const byCreation = await rows<{ id: string }>(
      "select id from events where start_time is not null order by created_at desc, id",
    );
    const byDate = await rows<{ id: string }>(
      "select id from events where start_time is not null order by occurred_on desc, start_time desc, created_at desc, id",
    );
    expect(byCreation.map((r) => r.id)).toEqual(byDate.map((r) => r.id));
  });

  it("snapshots rates: the author's default, the matter override, and zero for an external associate", async () => {
    await seed();
    const nordwind = await rows<{ author: string; rate_cents: number; billable: boolean; minutes: number }>(
      `select p.full_name as author, e.rate_cents, e.billable, e.minutes from events e
         join people p on p.id = e.author_person_id join matters m on m.id = e.matter_id where m.code = 'Φ-2026/045' order by e.occurred_on`,
    );
    expect(nordwind).toEqual([
      { author: "Μαρία Θεοδωρίδου", rate_cents: 18000, billable: true, minutes: 60 },
      { author: "Δημήτρης Αλεξίου", rate_cents: 0, billable: false, minutes: 0 },
    ]);
    const trainee = await rows("select distinct e.rate_cents from events e join people p on p.id = e.author_person_id where p.full_name = 'Θοδωρής Λαζαρίδης'");
    expect(trainee).toEqual([{ rate_cents: 6000 }]);
  });

  it("numbers the links of every entry 0, 1, 2 … without gaps", async () => {
    await seed();
    const gaps = await rows(
      `select event_id from event_links group by event_id
        having array_agg(position order by position) <> array(select generate_series(0, count(*)::int - 1))`,
    );
    expect(gaps).toEqual([]);
    expect(await rows("select 1 from event_links")).toHaveLength(16);
  });
});

describe("the seeded practice", () => {
  it("holds one practice and gives every business row its practice_id", async () => {
    await seed();
    expect(await rows("select id from practices")).toHaveLength(1);
    for (const table of ["people", "categories", "templates", "template_steps", "template_anchors", "clients", "matters", "matter_people", "matter_counters", "chains", "actions", "events", "event_links", "invoices", "payments"]) {
      const [row] = await rows<{ other: string }>(`select count(*) as other from "${table}" where practice_id <> (select id from practices)`);
      expect(row?.other, table).toBe("0");
    }
  });

  it("writes no audit row", async () => {
    await seed();
    expect(await rows("select id from audit_log")).toEqual([]);
  });

  it("gives six users a login each, and none for the external associates", async () => {
    await seed();
    const logins = await rows("select count(*) as n from auth_user u join auth_account a on a.user_id = u.id join people p on p.auth_user_id = u.id where p.kind = 'user'");
    expect(logins).toEqual([{ n: "6" }]);
    expect(await rows("select id from people where kind = 'external' and auth_user_id is not null")).toEqual([]);
  });
});

describe("the reset", () => {
  it("keeps the audit trail and the practice row and re-seeds to the same row counts", async () => {
    await seed();
    const [practice] = await rows<{ id: string }>("select id from practices");
    await pool.query(
      "insert into audit_log (practice_id, action, entity_type, meta) values ($1, 'view', 'today', '{}'::jsonb)",
      [practice?.id],
    );
    const counts = async () => (await rows<{ t: string; n: string }>(
      `select 'clients' as t, count(*)::text as n from clients union all select 'events', count(*)::text from events
       union all select 'people', count(*)::text from people union all select 'auth_user', count(*)::text from auth_user
       union all select 'invoices', count(*)::text from invoices union all select 'actions', count(*)::text from actions`,
    ));
    const before = await counts();

    const summary = await seed({ reset: true, today: "2027-02-03" });

    expect(summary).toMatchObject({ clients: 11, matters: 18, events: 37, steps: 33, eventLinks: 16, users: 6, externals: 5 });
    expect(await counts()).toEqual(before);
    expect(await rows<{ id: string }>("select id from practices")).toEqual([{ id: practice?.id }]);
    const audit = await rows("select action, entity_type from audit_log");
    expect(audit).toEqual([{ action: "view", entity_type: "today" }]);
  });

  it("works on an empty database", async () => {
    const summary = await seed({ reset: true });
    expect(summary.clients).toBe(11);
  });

  it("leaves no stored Idempotency-Key answer behind", async () => {
    await seed();
    const [event] = await rows<{ id: string; practice_id: string; author_person_id: string }>(
      "select id, practice_id, author_person_id from events order by id limit 1",
    );
    await pool.query(
      `insert into idempotency_keys (practice_id, person_id, route_key, key, request_hash, response_status, response_body, event_id)
       values ($1, $2, 'eventCreate', 'seed-reset-key-0123456789', repeat('b', 64), 201, '{}'::jsonb, $3)`,
      [event?.practice_id, event?.author_person_id, event?.id],
    );
    await seed({ reset: true });
    expect(await rows("select 1 from idempotency_keys")).toEqual([]);
  });
});

describe("the refusals", () => {
  it("refuse a second run without reset and leave the data as it was", async () => {
    await seed();
    await expect(seed()).rejects.toMatchObject({ name: "SeedRefusedError", reason: "not-empty" });
    expect(await rows("select count(*) as n from clients")).toEqual([{ n: "11" }]);
  });

  it("refuse a reset outside demo mode without deleting", async () => {
    await seed();
    await expect(seed({ reset: true, demoMode: false })).rejects.toMatchObject({ reason: "demo" });
    expect(await rows("select count(*) as n from clients")).toEqual([{ n: "11" }]);
  });

  it("refuse a short password before writing anything", async () => {
    await expect(seed({ password: "eleven-char" })).rejects.toBeInstanceOf(SeedRefusedError);
    expect(await rows("select id from practices")).toEqual([]);
    expect(await rows("select id from auth_user")).toEqual([]);
  });

  it("roll everything back when a step fails halfway", async () => {
    await seed();
    await pool.query("delete from payments; delete from invoices; delete from event_links; delete from events; delete from actions; delete from chains; delete from matter_anchor_dates; delete from matter_people; delete from matters; delete from matter_counters; delete from clients; delete from template_steps; delete from template_anchors; delete from templates; delete from categories; delete from calendar_feeds; delete from people;");
    // The logins of the first run are still there, so the next run fails on the duplicate email in its first step.
    await expect(seed()).rejects.toThrow();
    expect(await rows("select id from people")).toEqual([]);
    expect(await rows("select id from clients")).toEqual([]);
  });
});

// The reset guard that looks at the data (a second guard next to DEMO_MODE): it deletes only a database whose emails
// are all on the reserved domains `.example` and `.test` (and their subdomains; `.invalid` is NOT accepted, it is
// reserved by RFC 2606 but never used by the seed, so one that shows up is not seed data) and whose practice carries
// the demo name.
describe("the data guard of the reset", () => {
  const countOf = async (table: string) => (await rows<{ n: string }>(`select count(*)::text as n from "${table}"`))[0]?.n;
  const snapshot = async () => ({
    clients: await countOf("clients"),
    people: await countOf("people"),
    auth_user: await countOf("auth_user"),
    events: await countOf("events"),
    invoices: await countOf("invoices"),
  });

  it.each([
    ["a client email", "update clients set email = 'person@not-a-test-domain.invalid' where short_name = 'ΒΟΡΤΥΠ'", "clients"],
    ["a login email", "update auth_user set email = 'partner@some-law-firm.invalid' where email like 'maria@%'", "auth_user"],
    ["a person email", "update people set email = 'someone@real-looking.com' where initials = 'ΝΠ'", "people"],
  ])("refuses a reset when %s is not on a reserved domain, deleting nothing", async (_label, update, table) => {
    await seed();
    await pool.query(update);
    const before = await snapshot();
    const error = await seed({ reset: true }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SeedRefusedError);
    expect(error).toMatchObject({ reason: "not-demo-data" });
    const message = (error as Error).message;
    expect(message).toContain(table);
    expect(message).not.toMatch(/@/);
    expect(await snapshot()).toEqual(before);
  });

  it("refuses a reset when the practice carries another name, deleting nothing and renaming nothing", async () => {
    await seed();
    await pool.query("update practices set name = 'Real Practice'");
    const before = await snapshot();
    await expect(seed({ reset: true })).rejects.toMatchObject({ reason: "not-demo-data" });
    expect(await snapshot()).toEqual(before);
    expect(await rows("select name from practices")).toEqual([{ name: "Real Practice" }]);
  });

  it("refuses a run without reset on a practice with another name, instead of renaming it", async () => {
    await pool.query("insert into practices (name) values ('Real Practice')");
    await expect(seed()).rejects.toMatchObject({ reason: "not-demo-data" });
    expect(await rows("select name from practices")).toEqual([{ name: "Real Practice" }]);
    expect(await rows("select id from people")).toEqual([]);
  });

  it("accepts the reserved domains, their subdomains, and rows without an email", async () => {
    await seed();
    await pool.query("update clients set email = 'a@office.example.test' where short_name = 'ΒΟΡΤΥΠ'");
    await pool.query("update people set email = 'b@mail.test' where initials = 'ΝΠ'");
    await pool.query("update clients set email = null where short_name = 'Ελαιουργική'");
    await expect(seed({ reset: true })).resolves.toMatchObject({ clients: 11 });
  });

  it("is not fooled by a real domain that merely contains the word example or test", async () => {
    await seed();
    await pool.query("update clients set email = 'a@testing.com' where short_name = 'ΒΟΡΤΥΠ'");
    await expect(seed({ reset: true })).rejects.toMatchObject({ reason: "not-demo-data" });
    await pool.query("update clients set email = 'a@example.com' where short_name = 'ΒΟΡΤΥΠ'");
    await expect(seed({ reset: true })).rejects.toMatchObject({ reason: "not-demo-data" });
  });
});
