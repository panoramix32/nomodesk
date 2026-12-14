// Data access of steps (SPEC §3, §4.1). Every query is scoped by practice_id. Completing and reopening are single
// conditional UPDATE statements (`where status = …`), so a double submit cannot overwrite the first completion.
import { PROBLEM_CODES, type DueSource, type OffsetUnit, type Step } from "@nomodesk/shared";
import { and, eq, sql } from "drizzle-orm";
import type { Db, Tx } from "../../db/client.js";
import { actions } from "../../db/schema/index.js";
import { problem } from "../../lib/problem.js";
import { toStep } from "../matters/service.js";

export type ActionRow = typeof actions.$inferSelect;

/** What `actionsRepo.create` stores: a standalone step (no chain) or a step of a chain at `position`. */
export interface NewAction {
  practiceId: string;
  matterId: string;
  chainId?: string | null;
  position?: number | null;
  title: string;
  howNote?: string | null;
  ownerPersonId: string;
  dueOn: string | null;
  isDeadline?: boolean;
  dueSource?: DueSource;
  anchorLabel?: string | null;
  offsetValue?: number | null;
  offsetUnit?: OffsetUnit | null;
  createdBy: string;
}

export interface StepChange {
  step: Step;
  /** False when the step was already in the requested state (a double submit): nothing was written. */
  changed: boolean;
}

export const actionsRepo = {
  /** One step of the practice, or null. `lock: "share"` keeps a concurrent complete or edit from slipping in. */
  async getById(
    db: Db | Tx,
    practiceId: string,
    actionId: string,
    options: { lock?: "share" } = {},
  ): Promise<ActionRow | null> {
    const query = (db as Db)
      .select()
      .from(actions)
      .where(and(eq(actions.practiceId, practiceId), eq(actions.id, actionId)))
      .limit(1);
    const rows = await (options.lock === "share" ? query.for("share") : query);
    return rows[0] ?? null;
  },

  async create(tx: Db | Tx, input: NewAction): Promise<Step> {
    const rows = await (tx as Db)
      .insert(actions)
      .values({
        practiceId: input.practiceId,
        matterId: input.matterId,
        chainId: input.chainId ?? null,
        position: input.position ?? null,
        title: input.title,
        howNote: input.howNote ?? null,
        ownerPersonId: input.ownerPersonId,
        dueOn: input.dueOn,
        isDeadline: input.isDeadline ?? false,
        dueSource: input.dueSource ?? "manual",
        anchorLabel: input.anchorLabel ?? null,
        offsetValue: input.offsetValue ?? null,
        offsetUnit: input.offsetUnit ?? null,
        createdBy: input.createdBy,
      })
      .returning();
    const row = rows[0];
    if (!row) throw new Error("action insert returned no row");
    return toStep(row);
  },

  /**
   * Marks an open step done by `personId` and returns it with whether anything changed. A step that is already done is
   * returned untouched (`changed: false`): the first completion keeps its time and author. Null when the step is not
   * in the practice.
   */
  async completeStep(tx: Db | Tx, practiceId: string, actionId: string, personId: string): Promise<StepChange | null> {
    const updated = await (tx as Db)
      .update(actions)
      .set({ status: "done", doneAt: sql`now()`, doneBy: personId, updatedAt: sql`now()` })
      .where(and(eq(actions.practiceId, practiceId), eq(actions.id, actionId), eq(actions.status, "open")))
      .returning();
    if (updated[0]) return { step: toStep(updated[0]), changed: true };
    const current = await actionsRepo.getById(tx, practiceId, actionId);
    return current ? { step: toStep(current), changed: false } : null;
  },

  /** The same as {@link actionsRepo.completeStep} for the reverse move: a done step becomes open, without completion data. */
  async reopenStep(tx: Db | Tx, practiceId: string, actionId: string): Promise<StepChange | null> {
    const updated = await (tx as Db)
      .update(actions)
      .set({ status: "open", doneAt: null, doneBy: null, updatedAt: sql`now()` })
      .where(and(eq(actions.practiceId, practiceId), eq(actions.id, actionId), eq(actions.status, "done")))
      .returning();
    if (updated[0]) return { step: toStep(updated[0]), changed: true };
    const current = await actionsRepo.getById(tx, practiceId, actionId);
    return current ? { step: toStep(current), changed: false } : null;
  },

  /** Completes a step (the composer's "mark this step done"); a step outside the practice is 404. */
  async complete(tx: Db | Tx, practiceId: string, actionId: string, personId: string): Promise<Step> {
    const result = await actionsRepo.completeStep(tx, practiceId, actionId, personId);
    if (!result) throw problem(404, PROBLEM_CODES.notFound);
    return result.step;
  },
};
