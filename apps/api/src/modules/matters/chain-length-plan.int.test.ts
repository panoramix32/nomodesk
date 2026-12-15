// Performance guard of the chain-length subquery (SPEC §4.11, NFR p95): on a practice with thousands of chained steps the
// subquery of `chainLengthSql` must reach the steps of one chain through an index, never by scanning `actions` once per
// candidate row. Asserted on the query plan (EXPLAIN of the statements the API really sends), which does not depend on
// the speed of the machine, plus one loose wall-time guard for the register read.
import type { FastifyInstance, FastifyRequest } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AuditEntry, AuditRecorder } from "../../lib/audit.js";

const MATTERS = 2_000;
const STEPS_PER_CHAIN = 7;
const PERSON_HEADER = "x-test-person";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });

class NullRecorder implements AuditRecorder {
  async record(_db: unknown, _entry: AuditEntry): Promise<void> {}
}

async function one(text: string, params: unknown[] = []): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(text, params);
  return (rows[0] as { id: string }).id;
}

let practiceId = "";
let personId = "";
let app: FastifyInstance | null = null;

beforeAll(async () => {
  await pool.query(`truncate table practices restart identity cascade`);
  practiceId = await one(`insert into practices (name) values ('Γραφείο όγκου') returning id`);
  personId = await one(
    `insert into people (practice_id, kind, full_name, initials, default_rate_cents, is_admin, active)
     values ($1, 'user', 'Μαρία Όγκου', 'ΜΟ', 10000, true, true) returning id`,
    [practiceId],
  );
  const categoryId = await one(
    `insert into categories (practice_id, name, group_name, sort_order) values ($1, 'Ενοχικό', 'Αστικό', 1) returning id`,
    [practiceId],
  );
  const clientId = await one(
    `insert into clients (practice_id, name, type, name_search, created_by) values ($1, 'Πελάτης όγκου', 'legal', 'πελατησ ογκου', $2) returning id`,
    [practiceId, personId],
  );
  await pool.query(
    `insert into matters (practice_id, client_id, code, year, seq, category_id, title, title_search, status, lead_person_id, opened_on, created_by)
     select $1, $2, 'Φ-2026/' || lpad(g::text, 4, '0'), 2026, g, $3, 'Φάκελος ' || g, 'φακελοσ ' || g, 'active', $4, '2026-01-01', $4
     from generate_series(1, ${MATTERS}) g`,
    [practiceId, clientId, categoryId, personId],
  );
  await pool.query(
    `insert into chains (practice_id, matter_id, name, version) select practice_id, id, 'Αλυσίδα', 1 from matters where practice_id = $1`,
    [practiceId],
  );
  // Every step open and dated around the business date (14/12/2026), so each one is a candidate of both reads.
  await pool.query(
    `insert into actions (practice_id, matter_id, chain_id, position, title, owner_person_id, due_on, due_source, status, created_by)
     select c.practice_id, c.matter_id, c.id, p, 'Βήμα ' || p, $2, date '2026-12-10' + p, 'template', 'open', $2
     from chains c cross join generate_series(1, ${STEPS_PER_CHAIN}) p
     where c.practice_id = $1`,
    [practiceId, personId],
  );
  await pool.query(`analyze matters; analyze chains; analyze actions`);

  app = await buildApp({
    config: { LOG_LEVEL: "silent" },
    audit: new NullRecorder(),
    sessionResolver: async (request: FastifyRequest) =>
      request.headers[PERSON_HEADER] === "mo" ? { personId, practiceId, isAdmin: true, authUserId: `auth-${personId}` } : null,
  });
  await app.ready();
}, 60_000);

afterAll(async () => {
  await app?.close();
  await pool.end();
});

interface Statement {
  text: string;
  values: unknown[];
}

/** The statements the app's pool sends while `fn` runs. */
async function capture(fn: () => Promise<unknown>): Promise<Statement[]> {
  const client = (app as FastifyInstance).db.$client;
  const original = client.query.bind(client);
  const seen: Statement[] = [];
  (client as unknown as { query: unknown }).query = (...args: unknown[]) => {
    const [first, second] = args;
    if (typeof first === "string") seen.push({ text: first, values: (second as unknown[]) ?? [] });
    else if (first && typeof first === "object" && "text" in first) {
      const q = first as { text: string; values?: unknown[] };
      seen.push({ text: q.text, values: q.values ?? (Array.isArray(second) ? second : []) });
    }
    return (original as (...a: unknown[]) => unknown)(...args);
  };
  try {
    await fn();
  } finally {
    (client as unknown as { query: unknown }).query = original;
  }
  return seen;
}

interface PlanNode {
  "Node Type": string;
  "Relation Name"?: string;
  "Parent Relationship"?: string;
  Plans?: PlanNode[];
}

/** Scan nodes on `actions` found inside a subplan of the plan. */
function subplanScansOfActions(node: PlanNode, inSubplan = false): string[] {
  const here = inSubplan || node["Parent Relationship"] === "SubPlan";
  const found = here && node["Relation Name"] === "actions" ? [node["Node Type"]] : [];
  return [...found, ...(node.Plans ?? []).flatMap((child) => subplanScansOfActions(child, here))];
}

async function planOf(statement: Statement): Promise<PlanNode> {
  const { rows } = await pool.query<{ "QUERY PLAN": Array<{ Plan: PlanNode }> }>(
    `explain (format json) ${statement.text}`,
    statement.values,
  );
  return (rows[0] as { "QUERY PLAN": Array<{ Plan: PlanNode }> })["QUERY PLAN"][0]!.Plan;
}

const get = (url: string) => (app as FastifyInstance).inject({ method: "GET", url, headers: { [PERSON_HEADER]: "mo" } });

describe("chain length on a large practice", () => {
  it("reaches the steps of a chain through an index in the next-step read of the register", async () => {
    const statements = await capture(async () => expect((await get("/register")).statusCode).toBe(200));
    const nextSteps = statements.find((s) => s.text.includes("distinct on (\"actions\".\"matter_id\")") && s.text.includes("chain_steps"));
    expect(nextSteps, "the next-step statement was sent").toBeDefined();
    const scans = subplanScansOfActions(await planOf(nextSteps as Statement));
    expect(scans.length, "the subplan reads actions").toBeGreaterThan(0);
    expect(scans).not.toContain("Seq Scan");
  });

  it("reaches the steps of a chain through an index in the step read of Σήμερα", async () => {
    const statements = await capture(async () => expect((await get("/today")).statusCode).toBe(200));
    const steps = statements.find((s) => s.text.includes("chain_steps") && s.text.includes("\"matters\".\"title\""));
    expect(steps, "the step statement of Σήμερα was sent").toBeDefined();
    const scans = subplanScansOfActions(await planOf(steps as Statement));
    expect(scans.length, "the subplan reads actions").toBeGreaterThan(0);
    expect(scans).not.toContain("Seq Scan");
  });

  it("answers the register of 2 000 matters with 14 000 chained steps well within two seconds", async () => {
    await get("/register"); // warm-up: plans and connections
    const started = performance.now();
    const res = await get("/register");
    const elapsed = performance.now() - started;
    expect(res.statusCode).toBe(200);
    expect((res.json() as { totalActive: number }).totalActive).toBe(MATTERS);
    expect(elapsed).toBeLessThan(2_000);
  });
});
