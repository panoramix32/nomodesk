// Data access of clients (SPEC §3). Every query is scoped by practice_id; a client of another practice is never found.
import { and, eq } from "drizzle-orm";
import type { Db, Tx } from "../../db/client.js";
import { clients } from "../../db/schema/index.js";

export type ClientRow = typeof clients.$inferSelect;

export const clientsRepo = {
  /** One client of the practice, or null. */
  async getById(db: Db | Tx, practiceId: string, clientId: string): Promise<ClientRow | null> {
    const rows = await (db as Db)
      .select()
      .from(clients)
      .where(and(eq(clients.practiceId, practiceId), eq(clients.id, clientId)))
      .limit(1);
    return rows[0] ?? null;
  },
};
