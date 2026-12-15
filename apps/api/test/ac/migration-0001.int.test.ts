// Wave 3 acceptance test of migration 0001 (SPEC §3, ADR-26): the follow-up migration runs on a schema that holds the data
// of 0000_init, numbers the links of an entry in the order of their ids, adds the integrity of chain and matter, and a second
// run changes nothing. The schema is made for this test, outside the per-worker schema, and dropped when the test ends.
import { describe, expect, it } from "vitest";
import { MIGRATIONS_TABLE, runMigrations } from "../../src/db/migrate.js";
import { insertInitWorld, migrateOnlyInit, withOwnSchema } from "../helpers/ac/wave3-data.js";

describe("AC-DATA-3: migration 0001 on a database that holds data", () => {
  it("AC-DATA-3: after 0000_init and the remaining migrations the links are numbered 0, 1, 2 by id, chains and actions are tied by (id, matter_id) with cascade, a foreign step is refused with 23503, a standalone step is accepted, a matter delete cascades and a second run changes nothing", async () => {
    await withOwnSchema(async (db) => {
      await migrateOnlyInit(db.url);
      const world = await insertInitWorld(db);

      await runMigrations(db.url);

      // event_links.position: a non-null integer; the three links hold 0, 1, 2 in the order of their ids.
      const column = await db.query<{ data_type: string; is_nullable: string }>(
        `select data_type, is_nullable from information_schema.columns
          where table_schema = $1 and table_name = 'event_links' and column_name = 'position'`,
        [db.name],
      );
      expect(column, "event_links.position exists").toEqual([{ data_type: "integer", is_nullable: "NO" }]);
      const links = await db.query<{ id: string; position: number }>(`select id, position from event_links where event_id = $1 order by position`, [world.eventId]);
      expect(links, "the positions follow the order of the ids").toEqual(world.linkIdsInIdOrder.map((id, position) => ({ id, position })));

      // chains: unique (id, matter_id); actions: foreign key (chain_id, matter_id) to it with ON DELETE CASCADE.
      const unique = await db.query<{ columns: string[] }>(
        `select array(select a.attname::text from unnest(c.conkey) with ordinality k(attnum, ord) join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum order by k.ord) as columns
           from pg_constraint c where c.conrelid = format('%I.chains', $1::text)::regclass and c.contype = 'u'`,
        [db.name],
      );
      expect(unique.map((row) => [...row.columns].sort()), "chains has a unique constraint on (id, matter_id)").toContainEqual(["id", "matter_id"]);
      const foreign = await db.query<{ columns: string[]; target: string; on_delete: string }>(
        `select array(select a.attname::text from unnest(c.conkey) k(attnum) join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum order by a.attname) as columns,
                c.confrelid::regclass::text as target, c.confdeltype::text as on_delete
           from pg_constraint c where c.conrelid = format('%I.actions', $1::text)::regclass and c.contype = 'f'`,
        [db.name],
      );
      expect(
        foreign.some((row) => row.columns.join() === "chain_id,matter_id" && row.target.endsWith("chains") && row.on_delete === "c"),
        "actions has a foreign key (chain_id, matter_id) to chains with ON DELETE CASCADE",
      ).toBe(true);

      // A step of another matter's chain is refused; a standalone step is accepted.
      const insertStep = (matterId: string, chainId: string | null) =>
        db.stateOf(
          `insert into actions (practice_id, matter_id, chain_id, position, title, owner_person_id, due_on, created_by)
           values ($1, $2, $3, $4, 'Βήμα δοκιμής', $5, '2026-12-21', $5)`,
          [world.practiceId, matterId, chainId, chainId ? 3 : null, world.personId],
        );
      expect(await insertStep(world.otherMatterId, world.chainId), "a step whose chain belongs to another matter").toBe("23503");
      expect(await insertStep(world.otherMatterId, null), "a standalone step").toBeNull();

      // A second run changes nothing.
      const journal = () => db.query<{ n: string }>(`select count(*)::text as n from "${db.name}"."${MIGRATIONS_TABLE}"`);
      const shapeBefore = await db.query(`select table_name, column_name from information_schema.columns where table_schema = $1 order by 1, 2`, [db.name]);
      const journalBefore = await journal();
      await runMigrations(db.url);
      expect(await journal(), "the journal").toEqual(journalBefore);
      expect(await db.query(`select table_name, column_name from information_schema.columns where table_schema = $1 order by 1, 2`, [db.name]), "the columns").toEqual(shapeBefore);
      const linksAgain = await db.query<{ id: string; position: number }>(`select id, position from event_links where event_id = $1 order by position`, [world.eventId]);
      expect(linksAgain, "the links of the entry and their positions").toEqual(links);

      // Deleting the matter still removes its chain and its two steps.
      expect(await db.stateOf(`delete from matters where id = $1`, [world.matterId]), "the matter is deleted").toBeNull();
      const left = await db.query<{ chains: string; steps: string }>(
        `select (select count(*) from chains where matter_id = $1)::text as chains, (select count(*) from actions where chain_id = $2)::text as steps`,
        [world.matterId, world.chainId],
      );
      expect(left).toEqual([{ chains: "0", steps: "0" }]);
    });
  });
});
