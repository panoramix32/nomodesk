// The seed step contract (SPEC §9): `apps/api/src/seed/steps/*.ts` run in file-name order, each default-exporting a
// function of the shared context. A step writes through `ctx.db` (the seed's transaction) and records the ids it
// creates in `ctx.ids`, keyed by the prototype's keys: `practice`, users `MT`…, externals `x1`…, `cat:<key>`,
// templates `t1`…, clients `c1`…, matters `m1`…, steps `a1`…, events `e1`….
import type { Db, Tx } from "../db/client.js";

export interface SeedContext {
  /** The seed's transaction. */
  db: Db | Tx;
  /** The civil date the seed runs on (Athens); every seed date is relative to it. */
  today: string;
  ids: Record<string, string>;
  /** Password of every seeded user. */
  password: string;
}

export type SeedStep = (ctx: SeedContext) => Promise<void>;

/** The id a step recorded earlier; a missing key is a programming error in the step order. */
export function idOf(ctx: SeedContext, key: string): string {
  const id = ctx.ids[key];
  if (!id) throw new Error(`seed: no id recorded for "${key}" (is the step order right?)`);
  return id;
}
