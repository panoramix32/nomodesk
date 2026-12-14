// Data access of people (users and external associates, SPEC §3). Every query is scoped by practice_id; a person of
// another practice is never found.
import { and, eq } from "drizzle-orm";
import type { Db, Tx } from "../../db/client.js";
import { people } from "../../db/schema/index.js";
import { sortPeople } from "./service.js";

export type PersonRow = typeof people.$inferSelect;

export const peopleRepo = {
  /** One person of the practice (active or not), or null. */
  async getById(db: Db | Tx, practiceId: string, personId: string): Promise<PersonRow | null> {
    const rows = await (db as Db)
      .select()
      .from(people)
      .where(and(eq(people.practiceId, practiceId), eq(people.id, personId)))
      .limit(1);
    return rows[0] ?? null;
  },

  /** Active users and external associates: users first, then externals, each by name. */
  async listActive(db: Db | Tx, practiceId: string): Promise<PersonRow[]> {
    const rows = await (db as Db)
      .select()
      .from(people)
      .where(and(eq(people.practiceId, practiceId), eq(people.active, true)));
    return sortPeople(rows);
  },
};
