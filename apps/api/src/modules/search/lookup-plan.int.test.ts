// Performance guard of the lookup on a large practice (SPEC §4.7, NFR p95): 5 000 clients, 6 000 matters, 24 000 entries
// and 12 000 chained steps. Asserted on the query plans (EXPLAIN FORMAT JSON of the statements the API really sends),
// which do not depend on the speed of the machine: no scan of a table inside a per-row subplan, and counts and next steps
// reached through indexes for the few rows kept. Plus one loose wall-time bound per kind of query, one-character queries
// included. See also modules/matters/chain-length-plan.int.test.ts.
import type { FastifyInstance, FastifyRequest } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AuditEntry, AuditRecorder } from "../../lib/audit.js";

const CLIENTS = 5_000;
const MATTERS = 6_000;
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
  // Names alternate between a Greek and a Latin family so that one-character and short queries match thousands of rows.
  await pool.query(
    `insert into clients (practice_id, name, short_name, type, name_search, created_by)
     select $1, n.name, split_part(n.name, ' ', 1), 'legal', lower(n.name), $2
     from (select case when g % 2 = 0 then 'Alpha Client ' || g else 'alpha-bravo Company ' || g end as name from generate_series(1, ${CLIENTS}) g) n`,
    [practiceId, personId],
  );
  await pool.query(
    `insert into matters (practice_id, client_id, code, year, seq, category_id, title, title_search, status, lead_person_id, opened_on, closed_on, created_by)
     select $1, c.id, 'Φ-2026/' || lpad(g::text, 4, '0'), 2026, g, $2, 'Alpha matter ' || g, 'alpha matter ' || g,
            case when g % 4 = 0 then 'archived' else 'active' end, $3, date '2026-01-01' + (g % 300),
            case when g % 4 = 0 then date '2026-12-01' else null end, $3
     from generate_series(1, ${MATTERS}) g
     join lateral (select id from clients where practice_id = $1 order by id offset (g % ${CLIENTS}) limit 1) c on true`,
    [practiceId, categoryId, personId],
  );
  await pool.query(
    `insert into events (practice_id, matter_id, author_person_id, occurred_on, kind, note, billable, created_by)
     select $1, m.id, $2, date '2026-01-01' + (g % 340), 'note', 'Σημείωση ' || g, false, $2
     from matters m join generate_series(1, 4) g on true where m.practice_id = $1`,
    [practiceId, personId],
  );
  await pool.query(
    `insert into chains (practice_id, matter_id, name, version) select practice_id, id, 'Αλυσίδα', 1 from matters where practice_id = $1 and status = 'active'`,
    [practiceId],
  );
  await pool.query(
    `insert into actions (practice_id, matter_id, chain_id, position, title, owner_person_id, due_on, due_source, status, created_by)
     select c.practice_id, c.matter_id, c.id, p, 'Βήμα ' || p, $2, date '2026-12-10' + (p % 8), 'template', 'open', $2
     from chains c cross join generate_series(1, 3) p where c.practice_id = $1`,
    [practiceId, personId],
  );
  await pool.query(`analyze clients; analyze matters; analyze events; analyze chains; analyze actions`);

  app = await buildApp({
    config: { LOG_LEVEL: "silent" },
    audit: new NullRecorder(),
    sessionResolver: async (request: FastifyRequest) =>
      request.headers[PERSON_HEADER] === "mo" ? { personId, practiceId, isAdmin: true, authUserId: `auth-${personId}` } : null,
  });
  await app.ready();
}, 120_000);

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
      const query = first as { text: string; values?: unknown[] };
      seen.push({ text: query.text, values: query.values ?? (Array.isArray(second) ? second : []) });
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

async function planOf(statement: Statement): Promise<PlanNode> {
  const { rows } = await pool.query<{ "QUERY PLAN": Array<{ Plan: PlanNode }> }>(
    `explain (format json) ${statement.text}`,
    statement.values,
  );
  return (rows[0] as { "QUERY PLAN": Array<{ Plan: PlanNode }> })["QUERY PLAN"][0]!.Plan;
}

/** `relation: node type` of every scan node, and whether it sits inside a subplan. */
function scans(node: PlanNode, inSubplan = false): Array<{ relation: string; type: string; inSubplan: boolean }> {
  const here = inSubplan || node["Parent Relationship"] === "SubPlan" || node["Parent Relationship"] === "InitPlan";
  const own = node["Relation Name"] ? [{ relation: node["Relation Name"], type: node["Node Type"], inSubplan: here }] : [];
  return [...own, ...(node.Plans ?? []).flatMap((child) => scans(child, here))];
}

const get = (url: string) => (app as FastifyInstance).inject({ method: "GET", url, headers: { [PERSON_HEADER]: "mo" } });
const lookupUrl = (text: string) => `/lookup?q=${encodeURIComponent(text)}`;

/** The plans of every statement a lookup of `text` sends. */
async function plansOfLookup(text: string): Promise<Array<{ sql: string; plan: PlanNode }>> {
  const statements = await capture(async () => expect((await get(lookupUrl(text))).statusCode).toBe(200));
  const selects = statements.filter((s) => /^\s*select/i.test(s.text));
  expect(selects.length, "the lookup sent statements").toBeGreaterThan(0);
  const plans: Array<{ sql: string; plan: PlanNode }> = [];
  for (const statement of selects) plans.push({ sql: statement.text, plan: await planOf(statement) });
  return plans;
}

describe("the lookup on a large practice", () => {
  for (const text of ["", "α", "al", "alpha", "φ-2026/00", "alpha client 24"]) {
    it(`scans no table inside a per-row subplan for ${JSON.stringify(text)}`, async () => {
      for (const { sql, plan } of await plansOfLookup(text)) {
        const inSubplan = scans(plan).filter((s) => s.inSubplan && s.type === "Seq Scan");
        expect(inSubplan, sql.slice(0, 120)).toEqual([]);
      }
    });
  }

  it("reaches the matter counts and the next steps of the kept rows through indexes", async () => {
    const plans = await plansOfLookup("alpha");
    const counts = plans.find((p) => p.sql.includes("group by client_id"));
    expect(counts, "the count statement was sent").toBeDefined();
    expect(scans((counts as { plan: PlanNode }).plan).filter((s) => s.relation === "matters" && s.type === "Seq Scan")).toEqual([]);
    const steps = plans.find((p) => p.sql.includes("chain_steps"));
    expect(steps, "the next-step statement was sent").toBeDefined();
    expect(scans((steps as { plan: PlanNode }).plan).filter((s) => s.relation === "actions" && s.type === "Seq Scan")).toEqual([]);
  });

  it("answers every kind of query within the limits and well within two seconds", async () => {
    for (const text of ["", "α", "al", "alpha", "φ-2026/00", "alpha client 24", "zzzz"]) {
      await get(lookupUrl(text)); // warm-up: plans and connections
      const started = performance.now();
      const res = await get(lookupUrl(text));
      const elapsed = performance.now() - started;
      expect(res.statusCode, text).toBe(200);
      const body = res.json() as { clients: unknown[]; matters: unknown[] };
      expect(body.clients.length, text).toBeLessThanOrEqual(5);
      expect(body.matters.length, text).toBeLessThanOrEqual(6);
      expect(elapsed, `${JSON.stringify(text)} took ${Math.round(elapsed)} ms`).toBeLessThan(2_000);
    }
  });

  it("answers the duplicate hint of a common name well within two seconds, with at most three clients", async () => {
    await get("/clients/duplicates?name=alpha");
    const started = performance.now();
    const res = await get(`/clients/duplicates?name=${encodeURIComponent("alpha client")}`);
    const elapsed = performance.now() - started;
    expect(res.statusCode).toBe(200);
    expect((res.json() as { clients: unknown[] }).clients).toHaveLength(3);
    expect(elapsed).toBeLessThan(2_000);
  });
});
