// The idempotency module (SPEC §2.3, §4.2): no route of its own. It registers the hourly job `idempotency.cleanup`
// (minute 40, Europe/Athens), which deletes the stored answers older than 24 hours on the database clock. The claim,
// write and fill sequence is service.ts, called by the handlers of actionQuickTime and eventCreate.
import type { FastifyInstance } from "fastify";
import { deleteExpiredKeys } from "./repo.js";

export const IDEMPOTENCY_CLEANUP_JOB = { name: "idempotency.cleanup", cron: "40 * * * *" } as const;

/** The job's handler: a plain function over the database (tests call it directly, pg-boss never starts in tests). */
export async function cleanupIdempotencyKeys(app: Pick<FastifyInstance, "db" | "log">): Promise<number> {
  const deleted = await deleteExpiredKeys(app.db);
  // A count only: never a key, a hash or a stored body.
  app.log.info({ job: IDEMPOTENCY_CLEANUP_JOB.name, deleted }, "stored idempotency answers past retention deleted");
  return deleted;
}

export default async function idempotencyRoutes(app: FastifyInstance): Promise<void> {
  app.jobs.register(IDEMPOTENCY_CLEANUP_JOB.name, IDEMPOTENCY_CLEANUP_JOB.cron, async () => {
    await cleanupIdempotencyKeys(app);
  });
}
