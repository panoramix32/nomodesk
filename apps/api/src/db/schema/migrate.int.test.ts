// The migration and its runner against a real Postgres, in a private schema of this file (not the worker schema of
// test/setup): it migrates an empty schema, migrates it again, and exercises the constraints the SQL adds by hand.
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runMigrations } from "../migrate.js";

const base = process.env.TEST_DATABASE_URL || "postgres://app:app@127.0.0.1:55432/app_test";
const schema = `t2_migrate_${process.env.VITEST_POOL_ID ?? "1"}_${process.pid}`;
const url = new URL(base);
url.searchParams.set("options", `-c search_path=${schema}`);
const schemaUrl = url.toString();

const practice = "00000000-0000-4000-8000-0000000000a1";
let admin: pg.Client;
let db: pg.Client;

async function columns(): Promise<string[]> {
  const { rows } = await db.query<{ c: string }>(
    `select table_name || '.' || column_name || ':' || data_type || ':' || is_nullable as c
       from information_schema.columns where table_schema = $1 order by 1`,
    [schema],
  );
  return rows.map((r) => r.c);
}

beforeAll(async () => {
  admin = new pg.Client({ connectionString: base });
  await admin.connect();
  await admin.query(`drop schema if exists ${schema} cascade`);
  await admin.query(`create schema ${schema}`);
  db = new pg.Client({ connectionString: schemaUrl });
  await db.connect();
});

afterAll(async () => {
  await db?.end();
  await admin?.query(`drop schema if exists ${schema} cascade`);
  await admin?.end();
});

describe("runMigrations", () => {
  it("creates the whole schema in the connection's schema and nothing in public", async () => {
    await runMigrations(schemaUrl);
    const { rows } = await db.query<{ table_name: string }>(
      "select table_name from information_schema.tables where table_schema = $1 order by 1",
      [schema],
    );
    expect(rows.map((r) => r.table_name)).toEqual([
      "__drizzle_migrations",
      "actions",
      "attachments",
      "audit_log",
      "auth_account",
      "auth_session",
      "auth_user",
      "auth_verification",
      "calendar_feeds",
      "categories",
      "chains",
      "clients",
      "event_links",
      "events",
      "idempotency_keys",
      "invoices",
      "matter_anchor_dates",
      "matter_counters",
      "matter_people",
      "matters",
      "payments",
      "people",
      "practices",
      "template_anchors",
      "template_steps",
      "templates",
    ]);
    const fkTargets = await db.query<{ n: string }>(
      `select count(*)::text as n from pg_constraint c join pg_class t on t.oid = c.confrelid
         join pg_namespace s on s.oid = t.relnamespace
        where c.contype = 'f' and c.connamespace = $1::text::regnamespace and s.nspname <> $1::text`,
      [schema],
    );
    expect(fkTargets.rows[0]?.n).toBe("0");
  });

  it("is a no-op on a database that is already current", async () => {
    const before = await columns();
    await runMigrations(schemaUrl);
    await runMigrations(schemaUrl);
    expect(await columns()).toEqual(before);
    const { rows } = await db.query<{ n: string }>("select count(*)::text as n from __drizzle_migrations");
    // 0000, 0001 and 0002, each recorded once.
    expect(rows[0]?.n).toBe("3");
  });
});

describe("constraints added by hand", () => {
  beforeAll(async () => {
    await db.query("insert into practices (id, name) values ($1, 'Test practice')", [practice]);
  });

  it("refuses any update of an audit row", async () => {
    const { rows } = await db.query<{ id: string }>(
      "insert into audit_log (practice_id, action, entity_type) values ($1, 'view', 'today') returning id",
      [practice],
    );
    await expect(db.query("update audit_log set action = 'changed' where id = $1", [rows[0]?.id])).rejects.toThrow(
      /immutable/,
    );
    const after = await db.query<{ action: string }>("select action from audit_log where id = $1", [rows[0]?.id]);
    expect(after.rows[0]?.action).toBe("view");
  });

  it("deletes audit rows only once they are 24 months old on the database clock", async () => {
    const insert = (age: string) =>
      db.query<{ id: string }>(
        `insert into audit_log (practice_id, action, entity_type, at)
         values ($1, 'view', 'today', now() - $2::interval) returning id`,
        [practice, age],
      );
    const young = (await insert("23 months")).rows[0]?.id;
    const old = (await insert("25 months")).rows[0]?.id;
    await expect(db.query("delete from audit_log where id = $1", [young])).rejects.toThrow(/24-month retention/);
    await db.query("delete from audit_log where id = $1", [old]);
    const left = await db.query<{ id: string }>("select id from audit_log where id = any($1::uuid[])", [[young, old]]);
    expect(left.rows.map((r) => r.id)).toEqual([young]);
  });

  it("checks template step positions at commit, so a reorder may pass through duplicates", async () => {
    const person = await db.query<{ id: string }>(
      "insert into people (practice_id, kind, full_name, initials) values ($1, 'user', 'Test Person', 'TP') returning id",
      [practice],
    );
    expect(person.rows).toHaveLength(1);
    const cat = await db.query<{ id: string }>(
      "insert into categories (practice_id, name, group_name) values ($1, 'Cat', 'Group') returning id",
      [practice],
    );
    const tpl = await db.query<{ id: string }>(
      "insert into templates (practice_id, category_id, name) values ($1, $2, 'Tpl') returning id",
      [practice, cat.rows[0]?.id],
    );
    const templateId = tpl.rows[0]?.id;
    await db.query(
      `insert into template_steps (practice_id, template_id, position, title)
       values ($1, $2, 1, 'first'), ($1, $2, 2, 'second')`,
      [practice, templateId],
    );
    await db.query("begin");
    await db.query("update template_steps set position = 2 where title = 'first' and template_id = $1", [templateId]);
    await db.query("update template_steps set position = 1 where title = 'second' and template_id = $1", [templateId]);
    await db.query("commit");
    const order = await db.query<{ title: string }>(
      "select title from template_steps where template_id = $1 order by position",
      [templateId],
    );
    expect(order.rows.map((r) => r.title)).toEqual(["second", "first"]);

    await db.query("begin");
    await db.query("update template_steps set position = 1 where template_id = $1", [templateId]);
    await expect(db.query("commit")).rejects.toThrow(/template_steps_template_position_key/);
  });

  it("refuses a calendar feed hash that is not a SHA-256 hex digest", async () => {
    const person = await db.query<{ id: string }>(
      "insert into people (practice_id, kind, full_name, initials) values ($1, 'user', 'Feed Owner', 'FO') returning id",
      [practice],
    );
    await expect(
      db.query("insert into calendar_feeds (practice_id, person_id, token_hash) values ($1, $2, $3)", [
        practice,
        person.rows[0]?.id,
        "not-a-secret-token-in-clear-base64url-xxxxxx",
      ]),
    ).rejects.toThrow(/calendar_feeds_token_hash_check/);
  });

  it("allows one quick event per step, author and day", async () => {
    const ids = await db.query<{ person: string; client: string }>(
      `with p as (insert into people (practice_id, kind, full_name, initials) values ($1, 'user', 'Quick', 'Q') returning id),
            c as (insert into clients (practice_id, name, type, name_search, created_by)
                  select $1, 'Client', 'natural', 'client', id from p returning id)
       select (select id from p) as person, (select id from c) as client`,
      [practice],
    );
    const { person, client } = ids.rows[0] ?? { person: "", client: "" };
    const category = await db.query<{ id: string }>(
      "insert into categories (practice_id, name, group_name) values ($1, 'Quick cat', 'G') returning id",
      [practice],
    );
    const matter = await db.query<{ id: string }>(
      `insert into matters (practice_id, client_id, code, year, seq, category_id, title, title_search, lead_person_id,
                            opened_on, created_by)
       values ($1, $2, '2026/001', 2026, 1, $3, 'M', 'm', $4, '2026-12-14', $4) returning id`,
      [practice, client, category.rows[0]?.id, person],
    );
    const action = await db.query<{ id: string }>(
      `insert into actions (practice_id, matter_id, title, owner_person_id, created_by)
       values ($1, $2, 'Step', $3, $3) returning id`,
      [practice, matter.rows[0]?.id, person],
    );
    const quick = (source: string) =>
      db.query(
        `insert into events (practice_id, matter_id, occurred_on, minutes, kind, author_person_id, source,
                             source_action_id, created_by)
         values ($1, $2, '2026-12-14', 15, 'note', $3, $4, $5, $3)`,
        [practice, matter.rows[0]?.id, person, source, action.rows[0]?.id],
      );
    await quick("quick");
    await expect(quick("quick")).rejects.toThrow(/events_quick_unique_idx/);
    await quick("composer");
    await quick("composer");
  });
});
