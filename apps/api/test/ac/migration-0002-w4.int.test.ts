// Wave 4 acceptance test of migration 0002 (SPEC §3, §4.2, ADR-37): the follow-up migration runs on a schema that holds a
// matter with two entries, creates the table idempotency_keys with its keys and its deferred constraint trigger, changes
// nothing that existed before, and a second run changes nothing. The schema is made for this test, outside the per-worker
// schema, and dropped when the test ends. The probe transactions commit for real: the trigger fires at COMMIT.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { MIGRATIONS_TABLE, runMigrations } from "../../src/db/migrate.js";
import { withOwnSchema, type OwnSchema } from "../helpers/ac/wave3-data.js";
import { insertTwoEntryWorld, migrateFirst, type TwoEntryWorld } from "../helpers/ac/wave4.js";

const hashOf = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

/** Columns and constraints of the tables that exist in the schema, for "nothing that existed before has changed". */
async function shapeOf(db: OwnSchema, tables: string[]) {
  const columns = await db.query(
    `select table_name, column_name, data_type, is_nullable, coalesce(column_default, '') as column_default, ordinal_position
       from information_schema.columns where table_schema = $1 and table_name = any($2::text[]) order by 1, 2`,
    [db.name, tables],
  );
  const constraints = await db.query(
    `select conrelid::regclass::text as table_name, conname, contype::text as contype, pg_get_constraintdef(oid) as definition
       from pg_constraint where connamespace = $1::regnamespace and conrelid::regclass::text = any($2::text[]) order by 1, 2`,
    [db.name, tables],
  );
  return { columns, constraints };
}

const insertKeyRow = (world: TwoEntryWorld, key: string, over: { status?: number | null; body?: string | null; eventId?: string | null; routeKey?: string } = {}) => ({
  text: `insert into idempotency_keys (practice_id, person_id, route_key, key, request_hash, response_status, response_body, event_id, created_at)
         values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, now())`,
  params: [
    world.practiceId, world.personId, over.routeKey ?? "eventCreate", key, hashOf(key),
    over.status === undefined ? 201 : over.status,
    over.body === undefined ? '{"stored":true}' : over.body,
    over.eventId === undefined ? world.firstEventId : over.eventId,
  ],
});

describe("AC-DATA-4: migration 0002 on a database that holds data", () => {
  it("AC-DATA-4: after 0001 and the remaining migrations idempotency_keys exists with its non-null and nullable columns, practice and event keys, a unique key, a deferred trigger that fails COMMIT with 23514, cascades from the entry and the matter, no change to an earlier table, and a second run changes nothing", async () => {
    await withOwnSchema(async (db) => {
      await migrateFirst(db.url, 2);
      const world = await insertTwoEntryWorld(db);
      const before = await db.query<{ table_name: string }>(`select table_name from information_schema.tables where table_schema = $1`, [db.name]);
      const earlier = before.map((row) => row.table_name).filter((name) => name !== MIGRATIONS_TABLE);
      const shapeBefore = await shapeOf(db, earlier);

      await runMigrations(db.url);

      // The table and its columns.
      const exists = await db.query(`select 1 from information_schema.tables where table_schema = $1 and table_name = 'idempotency_keys'`, [db.name]);
      expect(exists, "the table idempotency_keys exists").toHaveLength(1);
      const columns = await db.query<{ column_name: string; is_nullable: string }>(
        `select column_name, is_nullable from information_schema.columns where table_schema = $1 and table_name = 'idempotency_keys'`,
        [db.name],
      );
      const nullable = new Map(columns.map((row) => [row.column_name, row.is_nullable]));
      for (const name of ["practice_id", "person_id", "route_key", "key", "request_hash", "created_at"]) {
        expect(nullable.get(name), `${name} is a non-null column`).toBe("NO");
      }
      for (const name of ["response_status", "response_body", "event_id"]) {
        expect(nullable.get(name), `${name} is a nullable column`).toBe("YES");
      }

      // The foreign keys: practice_id to practices, event_id to events with ON DELETE CASCADE.
      const foreign = await db.query<{ column_name: string; target: string; on_delete: string }>(
        `select a.attname::text as column_name, c.confrelid::regclass::text as target, c.confdeltype::text as on_delete
           from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
          where c.conrelid = format('%I.idempotency_keys', $1::text)::regclass and c.contype = 'f'`,
        [db.name],
      );
      const target = (column: string) => foreign.find((row) => row.column_name === column);
      expect(target("practice_id")?.target.endsWith("practices"), "practice_id references practices").toBe(true);
      expect(target("event_id")?.target.endsWith("events"), "event_id references events").toBe(true);
      expect(target("event_id")?.on_delete, "event_id cascades on delete").toBe("c");

      // Two stored answers, one per entry; a second row with the same key of the same person and route is refused.
      const first = insertKeyRow(world, "key-of-the-first-entry");
      expect(await db.stateOf(first.text, first.params), "the first stored answer").toBeNull();
      const second = insertKeyRow(world, "key-of-the-second-entry", { eventId: world.secondEventId });
      expect(await db.stateOf(second.text, second.params), "the second stored answer").toBeNull();
      const duplicate = insertKeyRow(world, "key-of-the-first-entry", { eventId: world.secondEventId });
      expect(await db.stateOf(duplicate.text, duplicate.params), "the same practice, person, route and key").toBe("23505");

      // The constraint trigger is deferred: the insert succeeds and the COMMIT fails with 23514, leaving 0 rows.
      const incomplete: Array<[string, { status?: number | null; body?: string | null; eventId?: string | null }]> = [
        ["response_status", { status: null }],
        ["response_body", { body: null }],
        ["event_id", { eventId: null }],
      ];
      for (const [column, over] of incomplete) {
        const key = `key-without-${column}`.replace(/_/g, "-");
        const row = insertKeyRow(world, key, over);
        expect(await db.stateOf("begin"), "a transaction opens").toBeNull();
        expect(await db.stateOf(row.text, row.params), `the insert that leaves ${column} null succeeds inside the transaction`).toBeNull();
        expect(await db.stateOf("commit"), `COMMIT with ${column} null`).toBe("23514");
        await db.stateOf("rollback");
        expect(await db.query(`select 1 from idempotency_keys where key = $1`, [key]), `no row of ${column} is left`).toEqual([]);
      }
      const filled = insertKeyRow(world, "key-filled-before-commit", { status: null, body: null, eventId: null });
      expect(await db.stateOf("begin")).toBeNull();
      expect(await db.stateOf(filled.text, filled.params), "a row with the 3 columns null").toBeNull();
      expect(
        await db.stateOf(
          `update idempotency_keys set response_status = 201, response_body = '{"stored":true}'::jsonb, event_id = $2 where key = $1`,
          ["key-filled-before-commit", world.firstEventId],
        ),
        "the 3 columns filled before COMMIT",
      ).toBeNull();
      expect(await db.stateOf("commit"), "COMMIT with the 3 columns filled").toBeNull();
      expect(await db.query(`select 1 from idempotency_keys where key = 'key-filled-before-commit'`), "the filled row is stored").toHaveLength(1);
      await db.query(`delete from idempotency_keys where key = 'key-filled-before-commit'`);

      // Deleting the first entry removes its stored row; deleting the matter removes the row of the second.
      const stored = async () => (await db.query<{ key: string }>(`select key from idempotency_keys order by key`)).map((row) => row.key);
      expect(await stored()).toEqual(["key-of-the-first-entry", "key-of-the-second-entry"]);
      expect(await db.stateOf(`delete from events where id = $1`, [world.firstEventId]), "the first entry is deleted").toBeNull();
      expect(await stored(), "its stored row went with it").toEqual(["key-of-the-second-entry"]);
      expect(await db.stateOf(`delete from matters where id = $1`, [world.matterId]), "the matter is deleted").toBeNull();
      expect(await stored(), "the row of the second entry went with the matter").toEqual([]);

      // No earlier table changed, and a second run changes nothing.
      expect(await shapeOf(db, earlier), "the columns and constraints of the earlier tables").toEqual(shapeBefore);
      const journal = () => db.query<{ n: string }>(`select count(*)::text as n from "${db.name}"."${MIGRATIONS_TABLE}"`);
      const journalBefore = await journal();
      const allBefore = await db.query(`select table_name, column_name from information_schema.columns where table_schema = $1 order by 1, 2`, [db.name]);
      const triggersBefore = await db.query(`select tgname from pg_trigger where not tgisinternal and tgrelid = format('%I.idempotency_keys', $1::text)::regclass order by 1`, [db.name]);
      await runMigrations(db.url);
      expect(await journal(), "the journal").toEqual(journalBefore);
      expect(await db.query(`select table_name, column_name from information_schema.columns where table_schema = $1 order by 1, 2`, [db.name]), "the columns").toEqual(allBefore);
      expect(await db.query(`select tgname from pg_trigger where not tgisinternal and tgrelid = format('%I.idempotency_keys', $1::text)::regclass order by 1`, [db.name]), "the triggers").toEqual(triggersBefore);
      expect(triggersBefore, "the table has its deferred constraint trigger").not.toEqual([]);
    });
  });
});
