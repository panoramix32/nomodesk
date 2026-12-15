// Data access of steps and chains (SPEC §3, §4.1, §4.4, §4.11). Every query is scoped by practice_id, and every step
// written carries the matter id of its chain (`chainLengthSql` correlates on matter_id). Completing and reopening are
// single conditional UPDATE statements (`where status = …`), so a double submit cannot overwrite the first completion.
import { PROBLEM_CODES, type Chain, type DueSource, type OffsetUnit, type Step } from "@nomodesk/shared";
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import type { Db, Tx } from "../../db/client.js";
import { actions, chains } from "../../db/schema/index.js";
import { problem } from "../../lib/problem.js";
import { toStep } from "../matters/service.js";
import type { StepPatch } from "./service.js";

export type ActionRow = typeof actions.$inferSelect;
export type ChainRecord = typeof chains.$inferSelect;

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

const values = (input: NewAction) => ({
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
});

/** Steps of a chain in position order (then creation, then id), as the matter page lists them. */
const chainStepOrder = [asc(actions.position), asc(actions.createdAt), asc(actions.id)] as const;

/**
 * Completes or reopens a step with one conditional UPDATE (`where status <> target`): a step already in the target
 * state is returned untouched (`changed: false`), so the first completion keeps its time and author. A step of a chain
 * changes the chain: its row is locked before the step's (lock order matter → chain → step, the same as a chain edit)
 * and its version is raised when, and only when, the step really changed, so a chain edit drafted before answers
 * 409 `chain.stale` instead of deleting a reopened step. Every caller (complete, reopen, the composer's "mark this
 * step done") goes through here. Null when the step is not in the practice.
 */
async function setStatus(
  tx: Db | Tx,
  practiceId: string,
  actionId: string,
  target: "open" | "done",
  set: { status: "open" | "done"; doneAt: ReturnType<typeof sql> | null; doneBy: string | null },
): Promise<StepChange | null> {
  const found = await actionsRepo.getById(tx, practiceId, actionId);
  if (!found) return null;
  // A step never moves to another chain, so its chain id read without a lock is the chain to lock.
  if (found.chainId !== null) await chainsRepo.lockById(tx, practiceId, found.chainId);
  const updated = await (tx as Db)
    .update(actions)
    .set({ ...set, updatedAt: sql`now()` })
    .where(and(eq(actions.practiceId, practiceId), eq(actions.id, actionId), ne(actions.status, target)))
    .returning();
  const row = updated[0];
  if (row) {
    if (row.chainId !== null) await chainsRepo.bumpVersion(tx, practiceId, row.chainId);
    return { step: toStep(row), changed: true };
  }
  const current = await actionsRepo.getById(tx, practiceId, actionId);
  return current ? { step: toStep(current), changed: false } : null;
}

export const actionsRepo = {
  /** One step of the practice, or null. `lock: "share"` keeps a concurrent complete or edit from slipping in. */
  async getById(
    db: Db | Tx,
    practiceId: string,
    actionId: string,
    options: { lock?: "share" | "update" } = {},
  ): Promise<ActionRow | null> {
    const query = (db as Db)
      .select()
      .from(actions)
      .where(and(eq(actions.practiceId, practiceId), eq(actions.id, actionId)))
      .limit(1);
    const rows = await (options.lock ? query.for(options.lock) : query);
    return rows[0] ?? null;
  },

  async create(tx: Db | Tx, input: NewAction): Promise<Step> {
    const rows = await (tx as Db).insert(actions).values(values(input)).returning();
    const row = rows[0];
    if (!row) throw new Error("action insert returned no row");
    return toStep(row);
  },

  /** Several steps in one statement (the steps of a new chain, the steps added by a chain edit). */
  async createMany(tx: Db | Tx, inputs: readonly NewAction[]): Promise<ActionRow[]> {
    if (inputs.length === 0) return [];
    return (tx as Db).insert(actions).values(inputs.map(values)).returning();
  },

  /** Writes the changed columns of one step (and `updated_at`); returns the row, or null when it is not in the practice. */
  async update(
    tx: Db | Tx,
    practiceId: string,
    actionId: string,
    patch: StepPatch & { position?: number },
  ): Promise<ActionRow | null> {
    const rows = await (tx as Db)
      .update(actions)
      .set({ ...patch, updatedAt: sql`now()` })
      .where(and(eq(actions.practiceId, practiceId), eq(actions.id, actionId)))
      .returning();
    return rows[0] ?? null;
  },

  /** Removes steps of the practice by id; returns how many went. */
  async deleteMany(tx: Db | Tx, practiceId: string, actionIds: readonly string[]): Promise<number> {
    if (actionIds.length === 0) return 0;
    const rows = await (tx as Db)
      .delete(actions)
      .where(and(eq(actions.practiceId, practiceId), inArray(actions.id, [...actionIds])))
      .returning({ id: actions.id });
    return rows.length;
  },

  /**
   * Marks an open step done by `personId` and returns it with whether anything changed. A step that is already done is
   * returned untouched (`changed: false`): the first completion keeps its time and author. Null when the step is not
   * in the practice.
   */
  async completeStep(tx: Db | Tx, practiceId: string, actionId: string, personId: string): Promise<StepChange | null> {
    return setStatus(tx, practiceId, actionId, "done", { status: "done", doneAt: sql`now()`, doneBy: personId });
  },

  /** The same as {@link actionsRepo.completeStep} for the reverse move: a done step becomes open, without completion data. */
  async reopenStep(tx: Db | Tx, practiceId: string, actionId: string): Promise<StepChange | null> {
    return setStatus(tx, practiceId, actionId, "open", { status: "open", doneAt: null, doneBy: null });
  },

  /** Completes a step (the composer's "mark this step done"); a step outside the practice is 404. */
  async complete(tx: Db | Tx, practiceId: string, actionId: string, personId: string): Promise<Step> {
    const result = await actionsRepo.completeStep(tx, practiceId, actionId, personId);
    if (!result) throw problem(404, PROBLEM_CODES.notFound);
    return result.step;
  },
};

export const chainsRepo = {
  /** Locks a chain of the practice `for update` (by id alone: the caller read it from a step of the practice). */
  async lockById(tx: Db | Tx, practiceId: string, chainId: string): Promise<void> {
    await (tx as Db)
      .select({ id: chains.id })
      .from(chains)
      .where(and(eq(chains.practiceId, practiceId), eq(chains.id, chainId)))
      .for("update");
  },

  /** Locks every chain of the matter `for update`, in id order (named dates move steps of several chains). */
  async lockForMatter(tx: Db | Tx, practiceId: string, matterId: string): Promise<string[]> {
    const rows = await (tx as Db)
      .select({ id: chains.id })
      .from(chains)
      .where(and(eq(chains.practiceId, practiceId), eq(chains.matterId, matterId)))
      .orderBy(asc(chains.id))
      .for("update");
    return rows.map((r) => r.id);
  },

  /**
   * The chain of the matter, its row locked until the transaction ends (`for update`): chain edits, and edits of one of
   * its steps, run one after the other. Null when the chain is not on that matter of the practice.
   */
  async lockForWrite(tx: Db | Tx, practiceId: string, matterId: string, chainId: string): Promise<ChainRecord | null> {
    const rows = await (tx as Db)
      .select()
      .from(chains)
      .where(and(eq(chains.practiceId, practiceId), eq(chains.matterId, matterId), eq(chains.id, chainId)))
      .limit(1)
      .for("update");
    return rows[0] ?? null;
  },

  async insert(
    tx: Db | Tx,
    input: { practiceId: string; matterId: string; name: string; templateId: string | null },
  ): Promise<ChainRecord> {
    const rows = await (tx as Db).insert(chains).values(input).returning();
    const row = rows[0];
    if (!row) throw new Error("chain insert returned no row");
    return row;
  },

  /** The steps of a chain (done and open), scoped by practice and the chain's matter; `lock` takes their row locks. */
  async listSteps(
    tx: Db | Tx,
    practiceId: string,
    matterId: string,
    chainId: string,
    options: { lock?: boolean } = {},
  ): Promise<ActionRow[]> {
    const query = (tx as Db)
      .select()
      .from(actions)
      .where(and(eq(actions.practiceId, practiceId), eq(actions.matterId, matterId), eq(actions.chainId, chainId)))
      .orderBy(...chainStepOrder);
    return options.lock ? query.for("update") : query;
  },

  /** Raises the version by one; the caller holds the row lock and has compared the version already. */
  async bumpVersion(tx: Db | Tx, practiceId: string, chainId: string): Promise<number> {
    const rows = await (tx as Db)
      .update(chains)
      .set({ version: sql`${chains.version} + 1` })
      .where(and(eq(chains.practiceId, practiceId), eq(chains.id, chainId)))
      .returning({ version: chains.version });
    const row = rows[0];
    if (!row) throw problem(404, PROBLEM_CODES.notFound);
    return row.version;
  },
};

/** The contract shape of a chain with its steps (already in position order). */
export function toChain(chain: ChainRecord, steps: readonly ActionRow[]): Chain {
  return {
    id: chain.id,
    matterId: chain.matterId,
    name: chain.name,
    templateId: chain.templateId,
    version: chain.version,
    steps: steps.map(toStep),
  };
}
