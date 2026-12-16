// Migration 0001 against a real Postgres, in a private schema of this file (never the worker schema): the pre-check
// stops the migration on a step attached to a chain of another matter and leaves the schema of 0000 and every row as
// they were; after the operator detaches the step the same migration runs, numbers the links of every entry by id, and
// the previous code version's inserts still pass.
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MIGRATIONS_FOLDER, migrationFailureReport, runMigrations } from "../migrate.js";

const base = process.env.TEST_DATABASE_URL || "postgres://app:app@127.0.0.1:55432/app_test";
const schema = `t34_m0001_${process.env.VITEST_POOL_ID ?? "1"}_${process.pid}`;
const url = new URL(base);
url.searchParams.set("options", `-c search_path=${schema}`);
const schemaUrl = url.toString();

let admin: pg.Client;
let db: pg.Client;

async function q<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query(text, params)).rows as T[];
}
async function one(text: string, params: unknown[] = []): Promise<string> {
  return ((await q<{ id: string }>(text, params))[0] as { id: string }).id;
}

/** Applies only 0000_init: a scratch folder holding that file and a journal with its one entry. */
async function migrateOnlyInit(): Promise<void> {
  const dir = mkdtempSync(path.join(tmpdir(), "nomodesk-m0001-"));
  try {
    const journal = JSON.parse(readFileSync(path.join(MIGRATIONS_FOLDER, "meta", "_journal.json"), "utf8")) as {
      entries: Array<{ idx: number; tag: string }>;
    };
    const first = journal.entries.find((entry) => entry.idx === 0);
    if (!first) throw new Error("the journal has no first entry");
    mkdirSync(path.join(dir, "meta"));
    copyFileSync(path.join(MIGRATIONS_FOLDER, `${first.tag}.sql`), path.join(dir, `${first.tag}.sql`));
    writeFileSync(path.join(dir, "meta", "_journal.json"), JSON.stringify({ ...journal, entries: [first] }));
    await runMigrations(schemaUrl, { migrationsFolder: dir });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

interface World {
  practiceId: string;
  personId: string;
  matterA: string;
  matterB: string;
  chainA: string;
  foreignStep: string;
  ownStep: string;
  threeLinks: string;
  twoLinks: string;
  noLinks: string;
}

let world: World;
const positionColumn = () =>
  q(`select 1 from information_schema.columns where table_schema = $1 and table_name = 'event_links' and column_name = 'position'`, [schema]);
const journalRows = async () => Number((await q<{ n: string }>(`select count(*)::text as n from __drizzle_migrations`))[0]?.n);

beforeAll(async () => {
  admin = new pg.Client({ connectionString: base });
  await admin.connect();
  await admin.query(`drop schema if exists ${schema} cascade`);
  await admin.query(`create schema ${schema}`);
  db = new pg.Client({ connectionString: schemaUrl });
  await db.connect();
  await migrateOnlyInit();

  const practiceId = await one(`insert into practices (name) values ('Practice') returning id`);
  const personId = await one(`insert into people (practice_id, kind, full_name, initials) values ($1, 'user', 'Owner', 'OW') returning id`, [practiceId]);
  const clientId = await one(
    `insert into clients (practice_id, name, type, name_search, created_by) values ($1, 'Client', 'legal', 'client', $2) returning id`,
    [practiceId, personId],
  );
  const categoryId = await one(`insert into categories (practice_id, name, group_name) values ($1, 'Cat', 'G') returning id`, [practiceId]);
  const matter = (code: string, seq: number) =>
    one(
      `insert into matters (practice_id, client_id, code, year, seq, category_id, title, title_search, lead_person_id, opened_on, created_by)
       values ($1, $2, $3, 2026, $4, $5, 'M', 'm', $6, '2026-10-01', $6) returning id`,
      [practiceId, clientId, code, seq, categoryId, personId],
    );
  const matterA = await matter("2026/001", 1);
  const matterB = await matter("2026/002", 2);
  const chainA = await one(`insert into chains (practice_id, matter_id, name) values ($1, $2, 'Chain') returning id`, [practiceId, matterA]);
  const stepOn = (matterId: string, position: number) =>
    one(
      `insert into actions (practice_id, matter_id, chain_id, position, title, owner_person_id, created_by)
       values ($1, $2, $3, $4, 'Step', $5, $5) returning id`,
      [practiceId, matterId, chainA, position, personId],
    );
  const ownStep = await stepOn(matterA, 1);
  // The row the pre-check exists for: a step of matter B on the chain of matter A.
  const foreignStep = await stepOn(matterB, 2);
  const entry = () =>
    one(
      `insert into events (practice_id, matter_id, occurred_on, kind, author_person_id, created_by)
       values ($1, $2, '2026-12-01', 'note', $3, $3) returning id`,
      [practiceId, matterA, personId],
    );
  const threeLinks = await entry();
  const twoLinks = await entry();
  const noLinks = await entry();
  const link = (id: string, eventId: string) =>
    q(`insert into event_links (id, practice_id, event_id, url) values ($1, $2, $3, $4)`, [id, practiceId, eventId, `https://example.test/${id.slice(-2)}`]);
  for (const id of ["00000000-0000-4000-8000-0000000000c3", "00000000-0000-4000-8000-0000000000c1", "00000000-0000-4000-8000-0000000000c2"]) {
    await link(id, threeLinks);
  }
  for (const id of ["00000000-0000-4000-8000-0000000000d2", "00000000-0000-4000-8000-0000000000d1"]) await link(id, twoLinks);
  world = { practiceId, personId, matterA, matterB, chainA, foreignStep, ownStep, threeLinks, twoLinks, noLinks };
});

afterAll(async () => {
  await db?.end();
  await admin?.query(`drop schema if exists ${schema} cascade`);
  await admin?.end();
});

describe("migration 0001 on a database with a step on a chain of another matter", () => {
  it("stops at the pre-check with 23503 on actions_chain_matter_fk and leaves the schema of 0000 and the rows as they were", async () => {
    const rowsBefore = await q(`select id, matter_id, chain_id, position from actions order by id`);
    const error = await runMigrations(schemaUrl).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).not.toBeNull();
    const report = migrationFailureReport(error).join("\n");
    expect(report).toContain("0001_links_order_chain_matter, statement 1 of");
    expect(report).toContain("SQLSTATE 23503");
    expect(report).toContain("actions_chain_matter_fk");
    // no id or value reaches the report
    expect(report).not.toContain(world.foreignStep);
    expect(report).not.toContain(world.matterB);

    expect(await positionColumn()).toHaveLength(0);
    expect(await journalRows()).toBe(1);
    expect(await q(`select id, matter_id, chain_id, position from actions order by id`)).toEqual(rowsBefore);
  });

  it("runs after the operator detaches the step: links numbered per entry by id, an entry without links untouched, and a second run changes nothing", async () => {
    await q(`update actions set chain_id = null, position = null where id = $1`, [world.foreignStep]);
    await runMigrations(schemaUrl);
    // 0000 was applied before; this run applies 0001 and every later migration (0002 of wave 4).
    expect(await journalRows()).toBe(3);
    const positions = await q<{ event_id: string; id: string; position: number }>(
      `select event_id, id, position from event_links order by event_id, position`,
    );
    const of = (eventId: string) => positions.filter((r) => r.event_id === eventId).map((r) => [r.id.slice(-2), r.position]);
    expect(of(world.threeLinks)).toEqual([["c1", 0], ["c2", 1], ["c3", 2]]);
    expect(of(world.twoLinks)).toEqual([["d1", 0], ["d2", 1]]);
    expect(of(world.noLinks)).toEqual([]);

    await runMigrations(schemaUrl);
    // A second run applies nothing: still 0000, 0001 and 0002.
    expect(await journalRows()).toBe(3);
    expect(await q(`select event_id, id, position from event_links order by event_id, position`)).toEqual(positions);
  });

  it("accepts the inserts of the previous code version: a link without a position gets 0, a step of its own chain and a standalone step pass", async () => {
    await q(`insert into event_links (practice_id, event_id, url) values ($1, $2, 'https://example.test/old')`, [world.practiceId, world.noLinks]);
    expect(await q(`select position from event_links where event_id = $1`, [world.noLinks])).toEqual([{ position: 0 }]);
    await expect(q(`update event_links set position = -1 where event_id = $1`, [world.noLinks])).rejects.toMatchObject({ code: "23514" });
    await q(
      `insert into actions (practice_id, matter_id, chain_id, position, title, owner_person_id, created_by) values ($1, $2, $3, 3, 'S', $4, $4)`,
      [world.practiceId, world.matterA, world.chainA, world.personId],
    );
    await expect(
      q(`update actions set chain_id = $1, position = 9 where id = $2`, [world.chainA, world.foreignStep]),
    ).rejects.toMatchObject({ code: "23503", constraint: "actions_chain_matter_fk" });
  });

  it("deletes a chain with its steps and a matter with its chains through both references without an error", async () => {
    const second = await one(`insert into chains (practice_id, matter_id, name) values ($1, $2, 'Second') returning id`, [world.practiceId, world.matterA]);
    await q(
      `insert into actions (practice_id, matter_id, chain_id, position, title, owner_person_id, created_by) values ($1, $2, $3, 1, 'S', $4, $4)`,
      [world.practiceId, world.matterA, second, world.personId],
    );
    await q(`delete from chains where id = $1`, [second]);
    expect(await q(`select 1 from actions where chain_id = $1`, [second])).toHaveLength(0);

    await q(`delete from matters where id = $1`, [world.matterA]);
    expect(await q(`select 1 from chains where matter_id = $1`, [world.matterA])).toHaveLength(0);
    expect(await q(`select 1 from actions where matter_id = $1`, [world.matterA])).toHaveLength(0);
    // the detached step of matter B stays, standalone
    expect(await q(`select chain_id, position from actions where id = $1`, [world.foreignStep])).toEqual([{ chain_id: null, position: null }]);
  });
});
