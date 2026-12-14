// Wave 1 acceptance tests of completing and reopening steps and their audit rows, on the demo data (SPEC §4.1, §7, §9).
// Each test seeds its own copy, because it changes steps. Callers are fake sessions of NP.
import { afterEach, describe, expect, it } from "vitest";
import { asPerson, createTestApp, truncateAll, type TestApp } from "../helpers/index.js";
import { count, matterByCode, NAMES, personByName, seedDemo, sql } from "../helpers/ac/office.js";

let app: TestApp | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

interface Seeded {
  api: TestApp;
  npId: string;
  matterId: string;
  /** Step 4 of the 6-step chain of Φ-2026/033. */
  step4: string;
}

async function seeded(): Promise<Seeded> {
  await truncateAll();
  await seedDemo();
  const np = await personByName(NAMES.np);
  const matter = await matterByCode("Φ-2026/033");
  const steps = await sql<{ id: string }>(
    `select id from actions where matter_id = $1 and position = 4 and status = 'open'`,
    [matter.id],
  );
  expect(steps, "step 4 of Φ-2026/033 is open").toHaveLength(1);
  app = await createTestApp({ sessionResolver: asPerson(np) });
  return { api: app, npId: np.id, matterId: matter.id, step4: (steps[0] as { id: string }).id };
}

type TodayBody = {
  overdue: Array<{ id: string }>;
  today: Array<{ id: string }>;
  upcoming: Array<{ id: string }>;
};
async function onToday(api: TestApp, stepId: string): Promise<boolean> {
  const res = await api.inject({ method: "GET", url: "/today" });
  expect(res.statusCode).toBe(200);
  const body = res.json() as TodayBody;
  return [...body.overdue, ...body.today, ...body.upcoming].some((s) => s.id === stepId);
}

describe("AC-ACT-1: completing a step", () => {
  it("AC-ACT-1: completing step 4 of Φ-2026/033 marks it done by NP, removes it from Σήμερα and moves the current step to 5 (4 of 6 done)", async () => {
    const { api, npId, matterId, step4 } = await seeded();
    expect(await onToday(api, step4), "the step is on Σήμερα before").toBe(true);

    const res = await api.inject({ method: "POST", url: `/actions/${step4}/complete` });
    expect(res.statusCode).toBe(200);
    const step = res.json() as { status: string; doneBy: string | null; doneAt: string | null };
    expect(step.status).toBe("done");
    expect(step.doneBy).toBe(npId);
    expect(step.doneAt).toBeTruthy();
    const row = await sql<{ status: string; done_by: string | null; done_at: Date | null }>(
      `select status, done_by, done_at from actions where id = $1`,
      [step4],
    );
    expect(row[0]).toMatchObject({ status: "done", done_by: npId });
    expect(row[0]?.done_at).not.toBeNull();

    expect(await onToday(api, step4), "the step is gone from Σήμερα").toBe(false);

    const page = await api.inject({ method: "GET", url: `/matters/${matterId}` });
    expect(page.statusCode).toBe(200);
    const chain = (page.json() as { chains: Array<{ steps: Array<{ position: number; status: string }> }> }).chains[0];
    expect(chain?.steps).toHaveLength(6);
    expect(chain?.steps.filter((s) => s.status === "done")).toHaveLength(4);
    const current = [...(chain?.steps ?? [])].sort((a, b) => a.position - b.position).find((s) => s.status === "open");
    expect(current?.position).toBe(5);
  });
});

describe("AC-ACT-2: reopening a step", () => {
  it("AC-ACT-2: a step completed a moment ago reopens with no completion data and is on Σήμερα again", async () => {
    const { api, step4 } = await seeded();
    expect(await onToday(api, step4), "the step is on Σήμερα before").toBe(true);
    expect((await api.inject({ method: "POST", url: `/actions/${step4}/complete` })).statusCode).toBe(200);

    const res = await api.inject({ method: "POST", url: `/actions/${step4}/reopen` });
    expect(res.statusCode).toBe(200);
    const step = res.json() as { status: string; doneBy: string | null; doneAt: string | null };
    expect(step).toMatchObject({ status: "open", doneBy: null, doneAt: null });
    const row = await sql<{ status: string; done_by: string | null; done_at: Date | null }>(
      `select status, done_by, done_at from actions where id = $1`,
      [step4],
    );
    expect(row[0]).toEqual({ status: "open", done_by: null, done_at: null });
    expect(await onToday(api, step4)).toBe(true);
  });
});

describe("AC-AUDIT-7: step writes are audited and fail closed", () => {
  it("AC-AUDIT-7: completing a step and logging +15′ each add one row (complete, quick_time) with the step and matter ids; with a failing recorder the step stays open and no event exists", async () => {
    const { api, npId, matterId, step4 } = await seeded();
    const audit = api.recordedAudit!;
    const quick = await sql<{ id: string; matter_id: string }>(
      `select id, matter_id from actions where title = 'Τελικό σχέδιο σύμβασης εκτελούντος — εργαστήριο αναλύσεων'`,
    );
    expect(quick, "the seeded step of the quick-time example").toHaveLength(1);
    const quickStep = quick[0] as { id: string; matter_id: string };

    audit.clear();
    expect((await api.inject({ method: "POST", url: `/actions/${step4}/complete` })).statusCode).toBe(200);
    expect(audit.entries).toHaveLength(1);
    expect(audit.entries[0]).toMatchObject({ actorPersonId: npId, action: "complete", entityId: step4, matterId });

    audit.clear();
    const logged = await api.inject({ method: "POST", url: `/actions/${quickStep.id}/quick-time`, payload: { minutes: 15 } });
    expect(logged.statusCode).toBe(200);
    expect(audit.entries).toHaveLength(1);
    expect(audit.entries[0]).toMatchObject({ actorPersonId: npId, action: "quick_time", entityId: quickStep.id, matterId: quickStep.matter_id });

    // A recorder that fails: the write is rolled back with its audit row.
    const others = await sql<{ id: string }>(
      `select a.id from actions a join matters m on m.id = a.matter_id
        where a.status = 'open' and m.status = 'active' and a.due_on is not null and a.id not in ($1, $2)
        order by a.due_on, a.id limit 2`,
      [step4, quickStep.id],
    );
    expect(others).toHaveLength(2);
    const [toComplete, toLog] = others.map((r) => r.id) as [string, string];
    const eventsBefore = await count("events");
    audit.fail();
    expect((await api.inject({ method: "POST", url: `/actions/${toComplete}/complete` })).statusCode).toBe(500);
    expect((await api.inject({ method: "POST", url: `/actions/${toLog}/quick-time`, payload: { minutes: 15 } })).statusCode).toBe(500);
    expect(await count("actions", "id = $1 and status = 'open' and done_at is null", [toComplete])).toBe(1);
    expect(await count("events")).toBe(eventsBefore);
    expect(await count("events", "source_action_id = $1", [toLog])).toBe(0);
  });
});
