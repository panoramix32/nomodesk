// Data access of the client writes (SPEC §3, §4.7). Every statement is scoped by practice_id; a client of another practice
// is never found, so an id from elsewhere answers 404 like an unknown one.
import { and, eq, sql } from "drizzle-orm";
import type { Db, Tx } from "../../db/client.js";
import { clients } from "../../db/schema/index.js";
import type { ClientRow } from "../clients/repo.js";
import { searchRepo } from "../search/repo.js";
import { containsPattern, LIKE_ESCAPE, normalizedSql, prefixPattern, scriptRankSql } from "../search/text.js";
import type { ClientValues, DuplicateCandidate } from "./service.js";

/**
 * What the hint reads from SQL before the rule of `isPossibleDuplicate` decides: far more than the three it shows. The
 * rows come in the order of the spec (Greek before Latin, then by name), so the first three of them are the ones shown
 * however many clients match.
 */
const CANDIDATE_LIMIT = 50;

const esc = sql.raw(`'${LIKE_ESCAPE}'`);

export const clientsWriteRepo = {
  async insert(
    tx: Tx,
    practiceId: string,
    createdBy: string,
    values: ClientValues & { nameSearch: string },
  ): Promise<ClientRow> {
    const rows = await tx
      .insert(clients)
      .values({ ...values, practiceId, createdBy })
      .returning();
    return rows[0] as ClientRow;
  },

  /** The client of the practice, row-locked until the transaction ends (two edits of one client run one after the other). */
  async lockById(tx: Tx, practiceId: string, clientId: string): Promise<ClientRow | null> {
    const rows = await tx
      .select()
      .from(clients)
      .where(and(eq(clients.practiceId, practiceId), eq(clients.id, clientId)))
      .for("update");
    return rows[0] ?? null;
  },

  async update(
    tx: Tx,
    practiceId: string,
    clientId: string,
    set: Partial<ClientValues> & { nameSearch?: string },
  ): Promise<ClientRow> {
    const rows = await tx
      .update(clients)
      .set({ ...set, updatedAt: sql`now()` })
      .where(and(eq(clients.practiceId, practiceId), eq(clients.id, clientId)))
      .returning();
    return rows[0] as ClientRow;
  },

  /**
   * Clients that may be a duplicate of a typed name, with their matter counts: the normalised name or short name contains
   * the query, or a query word of at least four characters starts a word of the name (SPEC §4.7). SQL narrows the field
   * (bounded by `CANDIDATE_LIMIT`); the service applies `isPossibleDuplicate`, the one statement of the rule, to the rows.
   */
  async duplicateCandidates(
    db: Db | Tx,
    practiceId: string,
    query: string,
    words: readonly string[],
  ): Promise<DuplicateCandidate[]> {
    const contains = containsPattern(query);
    const shortName = normalizedSql("c.short_name");
    const wordStarts = words.map(
      (word) =>
        sql`c.name_search like ${prefixPattern(word)} escape ${esc} or c.name_search like ${`% ${prefixPattern(word)}`} escape ${esc}`,
    );
    const matches = sql.join(
      [sql`c.name_search like ${contains} escape ${esc}`, sql`${shortName} like ${contains} escape ${esc}`, ...wordStarts],
      sql` or `,
    );
    const found = await (db as Db).execute<{
      id: string;
      name: string;
      short_name: string | null;
      city: string | null;
    }>(
      sql`select c.id, c.name, c.short_name, c.city
        from clients c
        where c.practice_id = ${practiceId} and (${matches})
        order by ${scriptRankSql("c.name_search")}, c.name_search collate "C", c.name collate "C", c.id
        limit ${CANDIDATE_LIMIT}`,
    );
    const counts = await searchRepo.matterCounts(
      db,
      practiceId,
      found.rows.map((r) => r.id),
    );
    const total = new Map(counts.map((c) => [c.clientId, c.activeCount + c.archivedCount]));
    return found.rows.map((r) => ({
      id: r.id,
      name: r.name,
      shortName: r.short_name,
      city: r.city,
      matterCount: total.get(r.id) ?? 0,
    }));
  },
};
