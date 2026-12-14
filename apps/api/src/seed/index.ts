// The demo seed (SPEC §9): `runSeed` loads the prototype's data into an empty database, or after `reset` into a database
// emptied of its business rows. The steps in `steps/*.ts` run in file-name order inside one transaction, so a failed
// seed leaves nothing behind. Everything is fictional; every date is relative to `today` (the Athens civil date of the
// business clock), so the seed day always has the same content. The seed writes no audit rows: it is an operator
// command, not an action of a user, and a reset must leave the trail untouched.
import { readdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { count, sql } from "drizzle-orm";
import { isIsoDate } from "@nomodesk/shared";
import type { Db, Tx } from "../db/client.js";
import { clients } from "../db/schema/clients.js";
import { actions, matters } from "../db/schema/matters.js";
import { events, eventLinks } from "../db/schema/events.js";
import { invoices } from "../db/schema/finance.js";
import { people } from "../db/schema/people.js";
import { categories, templates, templateSteps } from "../db/schema/taxonomy.js";
import { passwordPolicyIssue, PASSWORD_MAX, PASSWORD_MIN } from "../modules/auth/password.js";
import type { SeedContext, SeedStep } from "./context.js";
import { resetBusinessData } from "./reset.js";

export type { SeedContext, SeedStep } from "./context.js";

export interface SeedOptions {
  /** The Athens civil date the seed runs on, `YYYY-MM-DD`. */
  today: string;
  /** Password of every seeded user (12 to 128 characters). */
  password: string;
  /** Delete the business data first; refused unless `demoMode`. */
  reset: boolean;
  /** `DEMO_MODE=true`. */
  demoMode: boolean;
}

export interface SeedSummary {
  today: string;
  users: number;
  externals: number;
  categories: number;
  templates: number;
  templateSteps: number;
  clients: number;
  matters: number;
  events: number;
  eventLinks: number;
  steps: number;
  invoices: number;
}

export type SeedRefusal = "password" | "date" | "demo" | "not-empty";

/** The seed refuses to run; nothing was written. The message is safe to print (it never carries the password). */
export class SeedRefusedError extends Error {
  constructor(
    readonly reason: SeedRefusal,
    message: string,
  ) {
    super(message);
    this.name = "SeedRefusedError";
  }
}

const STEP_FILE = /^\d{2}-[a-z0-9-]+\.(ts|js)$/;
const SEED_LOCK_KEY = "nomodesk-seed";

/** The step functions of `steps/`, in file-name order. */
export async function loadSteps(): Promise<{ name: string; run: SeedStep }[]> {
  const dir = new URL("./steps/", import.meta.url);
  const names = readdirSync(fileURLToPath(dir))
    .filter((name) => STEP_FILE.test(name) && !name.endsWith(".d.ts"))
    .sort();
  const steps: { name: string; run: SeedStep }[] = [];
  for (const name of names) {
    const mod = (await import(pathToFileURL(fileURLToPath(new URL(name, dir))).href)) as { default?: unknown };
    if (typeof mod.default !== "function") throw new Error(`seed step ${name} has no default export`);
    steps.push({ name, run: mod.default as SeedStep });
  }
  return steps;
}

export async function runSeed(db: Db, options: SeedOptions): Promise<SeedSummary> {
  if (!isIsoDate(options.today)) throw new SeedRefusedError("date", "the seed day is not a calendar date (YYYY-MM-DD)");
  if (passwordPolicyIssue(options.password)) {
    throw new SeedRefusedError(
      "password",
      `SEED_USER_PASSWORD must have ${PASSWORD_MIN} to ${PASSWORD_MAX} characters; nothing was written`,
    );
  }
  if (options.reset && !options.demoMode) {
    throw new SeedRefusedError("demo", "--reset deletes all business data and is refused unless DEMO_MODE=true; nothing was deleted");
  }
  const steps = await loadSteps();

  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${SEED_LOCK_KEY}))`);
    if (options.reset) {
      await resetBusinessData(tx);
    } else {
      const [clientRows, peopleRows] = await Promise.all([
        tx.select({ n: count() }).from(clients),
        tx.select({ n: count() }).from(people),
      ]);
      if ((clientRows[0]?.n ?? 0) > 0 || (peopleRows[0]?.n ?? 0) > 0) {
        throw new SeedRefusedError("not-empty", "the practice already holds data; run the seed with --reset (demo only) to replace it");
      }
    }

    const ctx: SeedContext = { db: tx, today: options.today, ids: {}, password: options.password };
    for (const step of steps) await step.run(ctx);

    return summarise(tx, options.today);
  });
}

async function summarise(tx: Tx, today: string): Promise<SeedSummary> {
  const n = async (query: PromiseLike<{ n: number }[]>): Promise<number> => (await query)[0]?.n ?? 0;
  return {
    today,
    users: await n(tx.select({ n: count() }).from(people).where(sql`${people.kind} = 'user'`)),
    externals: await n(tx.select({ n: count() }).from(people).where(sql`${people.kind} = 'external'`)),
    categories: await n(tx.select({ n: count() }).from(categories)),
    templates: await n(tx.select({ n: count() }).from(templates)),
    templateSteps: await n(tx.select({ n: count() }).from(templateSteps)),
    clients: await n(tx.select({ n: count() }).from(clients)),
    matters: await n(tx.select({ n: count() }).from(matters)),
    events: await n(tx.select({ n: count() }).from(events)),
    eventLinks: await n(tx.select({ n: count() }).from(eventLinks)),
    steps: await n(tx.select({ n: count() }).from(actions)),
    invoices: await n(tx.select({ n: count() }).from(invoices)),
  };
}
