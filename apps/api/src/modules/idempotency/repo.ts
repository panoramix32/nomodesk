// The statements on `idempotency_keys` (SPEC §3, §4.2). Every statement of a request filters by `practice_id`; the
// hourly cleanup is the one statement over every practice (a retention job, like `audit.retention`). The 24 hours are
// measured on the database clock (`now()`, SPEC §2.5), never on the application's or the business clock.
import { IDEMPOTENCY_TTL_HOURS } from "@nomodesk/shared";
import { and, eq, sql } from "drizzle-orm";
import type { Db, Tx } from "../../db/client.js";
import { idempotencyKeys } from "../../db/schema/index.js";
import type { IdempotencyScope, IdempotencyStore, StoredKey } from "./service.js";

/** `created_at` older than the retention on the database clock: the row counts as absent. */
const expired = sql`${idempotencyKeys.createdAt} < now() - make_interval(hours => ${IDEMPOTENCY_TTL_HOURS}::int)`;

const scopeOf = (scope: IdempotencyScope) =>
  and(
    eq(idempotencyKeys.practiceId, scope.practiceId),
    eq(idempotencyKeys.personId, scope.personId),
    eq(idempotencyKeys.routeKey, scope.routeKey),
    eq(idempotencyKeys.key, scope.key),
  );

export const idempotencyRepo: IdempotencyStore<Db | Tx> = {
  async claim(tx, scope, requestHash) {
    // The first lock of the request: a second request under the same key waits here, on the unique index, until the
    // transaction holding the key has ended; then it inserts nothing (committed) or inserts (rolled back).
    const rows = await (tx as Db)
      .insert(idempotencyKeys)
      .values({
        practiceId: scope.practiceId,
        personId: scope.personId,
        routeKey: scope.routeKey,
        key: scope.key,
        requestHash,
      })
      .onConflictDoNothing({
        target: [idempotencyKeys.practiceId, idempotencyKeys.personId, idempotencyKeys.routeKey, idempotencyKeys.key],
      })
      .returning({ id: idempotencyKeys.id });
    return rows[0]?.id ?? null;
  },

  async find(tx, scope) {
    const rows = await (tx as Db)
      .select({
        id: idempotencyKeys.id,
        requestHash: idempotencyKeys.requestHash,
        responseStatus: idempotencyKeys.responseStatus,
        responseBody: idempotencyKeys.responseBody,
        expired: sql<boolean>`${expired}`,
      })
      .from(idempotencyKeys)
      .where(scopeOf(scope))
      .limit(1);
    const row = rows[0];
    return row ? ({ ...row, expired: row.expired === true } satisfies StoredKey) : null;
  },

  async takeOver(tx, scope, id, requestHash) {
    // One conditional statement: of two requests that found the same expired row, the second waits on the row lock of
    // the first, re-checks the condition on the row the first left behind (created_at of the present) and gets 0 rows.
    const rows = await (tx as Db)
      .update(idempotencyKeys)
      .set({
        requestHash,
        createdAt: sql`now()`,
        responseStatus: null,
        responseBody: null,
        eventId: null,
      })
      .where(and(eq(idempotencyKeys.id, id), eq(idempotencyKeys.practiceId, scope.practiceId), expired))
      .returning({ id: idempotencyKeys.id });
    return rows.length === 1;
  },

  async fill(tx, scope, id, answer) {
    const rows = await (tx as Db)
      .update(idempotencyKeys)
      .set({ responseStatus: answer.status, responseBody: answer.body, eventId: answer.eventId })
      .where(and(eq(idempotencyKeys.id, id), eq(idempotencyKeys.practiceId, scope.practiceId)))
      .returning({ body: idempotencyKeys.responseBody });
    const row = rows[0];
    if (!row) throw new Error("the claimed idempotency key row is gone before its answer was stored");
    return row.body;
  },
};

/** The handler of `idempotency.cleanup`: deletes every row older than the retention; returns how many went. */
export async function deleteExpiredKeys(db: Db | Tx): Promise<number> {
  const rows = await (db as Db).delete(idempotencyKeys).where(expired).returning({ id: idempotencyKeys.id });
  return rows.length;
}
