// Wave 2 acceptance tests of step writes (SPEC §4.4, §4.11, §5): adding and deleting standalone steps, replacing the open
// steps of a chain under its version, and the refusals of quick time. Chains and steps are written with SQL.
import { afterEach, describe, expect, it } from "vitest";
import { PROBLEM_CODES, type Chain, type Step, type TodayResponse } from "@nomodesk/shared";
import type { TestApp } from "../helpers/index.js";
import { count, createMatterWorld, insertStep, matterByCode, sql } from "../helpers/ac/office.js";
import {
  body, call, insertChain, insertChainStep, insertEventRow, isRefusal, officeWorld, problemOf, seededWorld, stepSnapshot, TODAY,
} from "../helpers/ac/wave2.js";

let app: TestApp | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

describe("AC-ACT-3: adding a step to a matter", () => {
  it("AC-ACT-3: a step for NP due 18/12/2026 is stored as a standalone open step and appears on NP's Σήμερα among the next four days", async () => {
    const world = await seededWorld();
    app = world.app;
    const matter = await matterByCode("Φ-2026/041");

    const res = await call(app, "mt", "POST", `/matters/${matter.id}/actions`, {
      title: "Ενημέρωση πελάτη", ownerPersonId: world.np.id, dueOn: "2026-12-18", isDeadline: false,
    });
    expect(res.statusCode).toBe(201);
    const step = body<Step>(res);
    expect(step).toMatchObject({
      title: "Ενημέρωση πελάτη", ownerPersonId: world.np.id, dueOn: "2026-12-18", chainId: null, position: null, status: "open",
      dueSource: "manual", matterId: matter.id,
    });
    expect(await count("actions", "id = $1 and chain_id is null and created_by = $2", [step.id, world.mt.id])).toBe(1);

    const today = body<TodayResponse>(await call(app, "np", "GET", "/today?scope=me"));
    expect(today.upcoming.map((s) => s.id)).toContain(step.id);
  });

  it("AC-ACT-3: an empty title, an unknown owner, an impossible date and an unknown field are refused, and an owner of another practice is not accepted", async () => {
    const world = await officeWorld();
    app = world.app;
    const { matterId } = await createMatterWorld(world.office);
    const valid = { title: "Ενημέρωση πελάτη", ownerPersonId: world.np.id, dueOn: "2026-12-18" };
    expect((await call(app, "mt", "POST", `/matters/${matterId}/actions`, valid)).statusCode).toBe(201);

    for (const bad of [{ ...valid, title: "" }, { ...valid, dueOn: "2026-02-31" }, { ...valid, colour: "red" }, { ...valid, ownerPersonId: world.other.mt.id }]) {
      const res = await call(app, "mt", "POST", `/matters/${matterId}/actions`, bad);
      expect(res.statusCode, JSON.stringify(bad)).toBe(400);
    }
    expect(await count("actions", "matter_id = $1", [matterId])).toBe(1);
  });
});

describe("AC-ACT-4: deleting a step", () => {
  it("AC-ACT-4: a standalone open step is deleted with 204; a step of a chain is refused with 409 and stays", async () => {
    const world = await officeWorld();
    app = world.app;
    const { matterId } = await createMatterWorld(world.office);
    const practiceId = world.office.practiceId;
    const standalone = await insertStep(practiceId, { matterId, ownerPersonId: world.mt.id, title: "Μεμονωμένο βήμα", dueOn: "2026-12-20" });
    const chainId = await insertChain(practiceId, matterId);
    const chained = await insertChainStep(practiceId, { matterId, chainId, position: 1, ownerPersonId: world.mt.id, title: "Βήμα αλυσίδας", dueOn: "2026-12-21" });

    const removed = await call(app, "mt", "DELETE", `/actions/${standalone}`);
    expect(removed.statusCode).toBe(204);
    expect(await count("actions", "id = $1", [standalone])).toBe(0);

    const refused = await call(app, "mt", "DELETE", `/actions/${chained}`);
    expect(refused.statusCode).toBe(409);
    expect(problemOf(refused).code).toBe(PROBLEM_CODES.chainStepDelete);
    expect(await count("actions", "id = $1", [chained])).toBe(1);
  });

  it("AC-ACT-4: another practice's step answers 404 and stays, while an own step is deleted", async () => {
    const world = await officeWorld();
    app = world.app;
    const own = await createMatterWorld(world.office, "Φ-2026/001");
    const foreign = await createMatterWorld(world.other, "Φ-2026/001");
    const ownStep = await insertStep(world.office.practiceId, { matterId: own.matterId, ownerPersonId: world.mt.id, title: "Δικό μου", dueOn: null });
    const foreignStep = await insertStep(world.other.practiceId, { matterId: foreign.matterId, ownerPersonId: world.other.mt.id, title: "Ξένο", dueOn: null });
    expect((await call(app, "mt", "DELETE", `/actions/${ownStep}`)).statusCode).toBe(204);
    expect((await call(app, "mt", "DELETE", `/actions/${foreignStep}`)).statusCode).toBe(404);
    expect(await count("actions", "id = $1", [foreignStep])).toBe(1);
  });
});

describe("AC-STEP-6: replacing the open steps of a chain", () => {
  async function chainAtVersion4() {
    const world = await officeWorld();
    app = world.app;
    const { matterId } = await createMatterWorld(world.office);
    const practiceId = world.office.practiceId;
    const chainId = await insertChain(practiceId, matterId, { name: "Αλυσίδα δοκιμής", version: 4 });
    const owner = world.np.id;
    const done = [];
    for (const position of [1, 2, 3]) {
      done.push(await insertChainStep(practiceId, { matterId, chainId, position, ownerPersonId: owner, title: `Ολοκληρωμένο ${position}`, dueOn: `2026-12-0${position}`, status: "done" }));
    }
    const a = await insertChainStep(practiceId, { matterId, chainId, position: 4, ownerPersonId: owner, title: "Βήμα Α", dueOn: "2026-12-20" });
    const b = await insertChainStep(practiceId, { matterId, chainId, position: 5, ownerPersonId: owner, title: "Βήμα Β", dueOn: "2026-12-22" });
    const c = await insertChainStep(practiceId, { matterId, chainId, position: 6, ownerPersonId: owner, title: "Βήμα Γ", dueOn: "2026-12-24" });
    return { world, matterId, chainId, done, a, b, c, owner };
  }

  const input = (id: string | undefined, title: string, ownerPersonId: string, dueOn: string | null) => ({
    ...(id ? { id } : {}), title, ownerPersonId, dueOn, isDeadline: false,
  });

  it("AC-STEP-6: at version 4 dropping one open step, reordering two and adding one answers version 5 with the done steps untouched and the open steps in positions 4 to 6", async () => {
    const { world, matterId, chainId, done, a, b, c, owner } = await chainAtVersion4();
    const res = await call(world.app, "mt", "PUT", `/matters/${matterId}/chains/${chainId}/steps`, {
      version: 4,
      steps: [
        input(c, "Βήμα Γ", owner, "2026-12-28"),
        input(a, "Βήμα Α", owner, "2026-12-20"),
        input(undefined, "Νέο βήμα", world.tl.id, "2026-12-30"),
      ],
    });
    expect(res.statusCode).toBe(200);
    const chain = body<Chain>(res);
    expect(chain.version).toBe(5);
    expect(chain.steps.map((s) => [s.position, s.title, s.status])).toEqual([
      [1, "Ολοκληρωμένο 1", "done"], [2, "Ολοκληρωμένο 2", "done"], [3, "Ολοκληρωμένο 3", "done"],
      [4, "Βήμα Γ", "open"], [5, "Βήμα Α", "open"], [6, "Νέο βήμα", "open"],
    ]);
    expect(chain.steps.slice(0, 3).map((s) => s.id)).toEqual(done);
    expect(chain.steps[3]).toMatchObject({ id: c, dueOn: "2026-12-28", dueSource: "manual" });
    expect(chain.steps[4]).toMatchObject({ id: a, dueOn: "2026-12-20", dueSource: "template" });
    expect(chain.steps[5]).toMatchObject({ ownerPersonId: world.tl.id, dueOn: "2026-12-30" });

    expect(await count("actions", "id = $1", [b])).toBe(0);
    expect(await count("actions", "chain_id = $1", [chainId])).toBe(6);
    const stored = await sql<{ version: number }>(`select version from chains where id = $1`, [chainId]);
    expect(stored[0]?.version).toBe(5);
    const doneRows = await sql<{ position: number; status: string }>(`select position, status from actions where chain_id = $1 and status = 'done' order by position`, [chainId]);
    expect(doneRows).toEqual([1, 2, 3].map((position) => ({ position, status: "done" })));
  });

  it("AC-STEP-6: the seeded chain of Φ-2026/057 that starts at position 3 keeps its positions and a new step takes position 5", async () => {
    const world = await seededWorld();
    app = world.app;
    const matter = await matterByCode("Φ-2026/057");
    const chain = (await sql<{ id: string; version: number }>(`select id, version from chains where matter_id = $1`, [matter.id]))[0]!;
    const steps = await sql<{ id: string; title: string; owner_person_id: string; due_on: string }>(
      `select id, title, owner_person_id, due_on::text as due_on from actions where chain_id = $1 order by position`, [chain.id],
    );
    expect(steps.map((s) => s.title)).toHaveLength(2);

    const res = await call(app, "mt", "PUT", `/matters/${matter.id}/chains/${chain.id}/steps`, {
      version: chain.version,
      steps: [
        ...steps.map((s) => input(s.id, s.title, s.owner_person_id, s.due_on)),
        input(undefined, "Πρόσθετο βήμα", world.mt.id, "2026-12-30"),
      ],
    });
    expect(res.statusCode).toBe(200);
    const updated = body<Chain>(res);
    expect(updated.version).toBe(chain.version + 1);
    expect(updated.steps.map((s) => s.position)).toEqual([3, 4, 5]);
    expect(updated.steps[2]?.title).toBe("Πρόσθετο βήμα");
  });

  it("AC-STEP-6: a list naming a step of another chain or a done step is refused and the chain is unchanged", async () => {
    const { world, matterId, chainId, done, a, owner } = await chainAtVersion4();
    const otherChain = await insertChain(world.office.practiceId, matterId, { name: "Άλλη αλυσίδα", version: 1 });
    const foreignStep = await insertChainStep(world.office.practiceId, { matterId, chainId: otherChain, position: 1, ownerPersonId: owner, title: "Βήμα άλλης αλυσίδας", dueOn: "2026-12-25" });
    const before = await stepSnapshot(matterId);
    const url = `/matters/${matterId}/chains/${chainId}/steps`;

    const ok = await call(world.app, "mt", "PUT", url, { version: 4, steps: [input(a, "Βήμα Α", owner, "2026-12-20")] });
    expect(ok.statusCode).toBe(200);
    expect(ok.statusCode).toBe(200);
    const afterOk = await stepSnapshot(matterId);
    expect(afterOk).not.toEqual(before);

    for (const id of [foreignStep, done[0] as string]) {
      const res = await call(world.app, "mt", "PUT", url, { version: 5, steps: [input(id, "Βήμα", owner, "2026-12-26")] });
      expect(isRefusal(res), `status ${res.statusCode}`).toBe(true);
    }
    expect(await stepSnapshot(matterId)).toEqual(afterOk);
    expect((await sql<{ version: number }>(`select version from chains where id = $1`, [chainId]))[0]?.version).toBe(5);
  });
});

describe("AC-STEP-7: a stale version", () => {
  async function chainAtVersion5() {
    const world = await officeWorld();
    app = world.app;
    const { matterId } = await createMatterWorld(world.office);
    const chainId = await insertChain(world.office.practiceId, matterId, { version: 5 });
    const step = await insertChainStep(world.office.practiceId, { matterId, chainId, position: 1, ownerPersonId: world.np.id, title: "Βήμα", dueOn: "2026-12-20" });
    return { world, matterId, chainId, step };
  }

  it("AC-STEP-7: a list sent with version 4 to a chain at version 5 answers 409 chain.stale and no step has changed", async () => {
    const { world, matterId, chainId, step } = await chainAtVersion5();
    const before = await stepSnapshot(matterId);
    const res = await call(world.app, "mt", "PUT", `/matters/${matterId}/chains/${chainId}/steps`, {
      version: 4, steps: [{ id: step, title: "Άλλος τίτλος", ownerPersonId: world.tl.id, dueOn: "2026-12-29", isDeadline: true }],
    });
    expect(res.statusCode).toBe(409);
    expect(problemOf(res).code).toBe("chain.stale");
    expect(await stepSnapshot(matterId)).toEqual(before);
    expect((await sql<{ version: number }>(`select version from chains where id = $1`, [chainId]))[0]?.version).toBe(5);
  });

  it("AC-STEP-7: two simultaneous lists with the current version end with exactly one accepted and the version raised once", async () => {
    const { world, matterId, chainId, step } = await chainAtVersion5();
    const send = (title: string) =>
      call(world.app, "mt", "PUT", `/matters/${matterId}/chains/${chainId}/steps`, {
        version: 5, steps: [{ id: step, title, ownerPersonId: world.np.id, dueOn: "2026-12-20", isDeadline: false }],
      });
    const results = await Promise.all([send("Πρώτος τίτλος"), send("Δεύτερος τίτλος")]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.statusCode === 409) ? problemOf(results.find((r) => r.statusCode === 409)!).code : null).toBe("chain.stale");
    expect((await sql<{ version: number }>(`select version from chains where id = $1`, [chainId]))[0]?.version).toBe(6);
  });
});

describe("AC-TIME-6: the refusals of quick time", () => {
  it("AC-TIME-6: the problem codes are action.done and time.day-limit", () => {
    const codes = PROBLEM_CODES as Record<string, string | undefined>;
    expect(codes.actionDone).toBe("action.done");
    expect(codes.timeDayLimit).toBe("time.day-limit");
  });

  it("AC-TIME-6: 30 minutes on a completed step answer 409 with action.done and create no event", async () => {
    const world = await seededWorld();
    app = world.app;
    const m041 = await matterByCode("Φ-2026/041");
    const stepId = await insertStep(world.practiceId, { matterId: m041.id, ownerPersonId: world.mt.id, title: "Ολοκληρωμένο βήμα δοκιμής", dueOn: "2026-12-10", status: "done", doneBy: world.mt.id });
    const events = await count("events");
    const res = await call(app, "mt", "POST", `/actions/${stepId}/quick-time`, { minutes: 30 });
    expect(res.statusCode).toBe(409);
    expect(problemOf(res).code).toBe((PROBLEM_CODES as Record<string, string | undefined>).actionDone);
    expect(problemOf(res).code).toBe("action.done");
    expect(await count("events")).toBe(events);
  });

  it("AC-TIME-6: 30 minutes on an open step whose quick entry already holds 1425 minutes answer 409 with time.day-limit and leave the entry at 1425", async () => {
    const world = await seededWorld();
    app = world.app;
    const m041 = await matterByCode("Φ-2026/041");
    const stepId = await insertStep(world.practiceId, { matterId: m041.id, ownerPersonId: world.mt.id, title: "Ανοιχτό βήμα δοκιμής", dueOn: "2026-12-20" });
    const eventId = await insertEventRow(world.practiceId, {
      matterId: m041.id, authorId: world.mt.id, occurredOn: TODAY, minutes: 1425, source: "quick", sourceActionId: stepId, billable: true, rateCents: 15000,
    });
    const events = await count("events");
    const res = await call(app, "mt", "POST", `/actions/${stepId}/quick-time`, { minutes: 30 });
    expect(res.statusCode).toBe(409);
    expect(problemOf(res).code).toBe((PROBLEM_CODES as Record<string, string | undefined>).timeDayLimit);
    expect(problemOf(res).code).toBe("time.day-limit");
    expect(await count("events")).toBe(events);
    expect((await sql<{ minutes: number }>(`select minutes from events where id = $1`, [eventId]))[0]?.minutes).toBe(1425);
  });
});
