// Wave 4 acceptance tests of the Idempotency-Key on one-click time and entry create (SPEC §4.2, §3, §7, ADR-33, ADR-37): a
// repeated request is answered once from the stored answer, another request under the same key answers 409, a malformed key
// answers 400, a refused request stores nothing, two requests at once write once, and a row older than 24 hours on the
// database clock is taken over by one request and deleted by the hourly job. The business clock is pinned to 14/12/2026;
// the 24 hours run on the database's now(), so the rows are aged with SQL relative to it (SPEC §2.5).
import { afterEach, describe, expect, it } from "vitest";
import type { QuickTimeResponse } from "@nomodesk/shared";
import type { TestApp } from "../helpers/index.js";
import { count, insertStep, matterByCode, sql } from "../helpers/ac/office.js";
import { body, call, problemOf, seededWorld, TODAY, type SeededWorld } from "../helpers/ac/wave2.js";
import { expectIdempotencyTable, keyed, keyOf, quickEntries, storedRows } from "../helpers/ac/wave4.js";

let app: TestApp | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

async function world(): Promise<SeededWorld & { matterId: string }> {
  const w = await seededWorld();
  app = w.app;
  const matter = await matterByCode("Φ-2026/041");
  return { ...w, matterId: matter.id };
}

let stepNumber = 0;
/** An open step of MT on the matter, with no quick entry today. */
async function openStep(w: SeededWorld & { matterId: string }, owner: "mt" | "np" = "mt"): Promise<string> {
  stepNumber += 1;
  return insertStep(w.practiceId, {
    matterId: w.matterId, ownerPersonId: w[owner].id, title: `Βήμα για μία καταγραφή ${stepNumber}`, dueOn: "2026-12-20",
  });
}

const quick = (minutes: 15 | 30) => ({ minutes });
const minutesOf = (res: { body: string }): number => body<QuickTimeResponse>(res).minutes;
const quickAudit = (w: SeededWorld) => w.app.recordedAudit?.byAction("quick_time") ?? [];

describe("AC-IDEM-1: a repeated one-click request is answered once", () => {
  it("AC-IDEM-1: +15 under the key K1 sent twice answers 200 twice with equal bodies of 15 minutes, leaves 1 quick entry of 15 and 1 quick_time audit row, and K2 answers 30 minutes with a second row", async () => {
    const w = await world();
    const step = await openStep(w);
    const k1 = keyOf("idem1-first");
    const k2 = keyOf("idem1-second");
    const auditBefore = quickAudit(w).length;

    const first = await keyed(w.app, "mt", "POST", `/actions/${step}/quick-time`, quick(15), k1);
    const second = await keyed(w.app, "mt", "POST", `/actions/${step}/quick-time`, quick(15), k1);
    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    expect(minutesOf(first), "the first answer reports 15 minutes").toBe(15);
    expect(second.body, "the repeat is answered with the stored body").toBe(first.body);
    expect((await quickEntries(step)).map((e) => e.minutes), "one quick entry of 15 minutes").toEqual([15]);
    expect(quickAudit(w).length - auditBefore, "one new quick_time row").toBe(1);

    const third = await keyed(w.app, "mt", "POST", `/actions/${step}/quick-time`, quick(15), k2);
    expect(third.statusCode).toBe(200);
    expect(minutesOf(third), "another key is another click").toBe(30);
    expect((await quickEntries(step)).map((e) => e.minutes)).toEqual([30]);
    expect(quickAudit(w).length - auditBefore, "a second quick_time row").toBe(2);
  });
});

describe("AC-IDEM-2: a repeated entry create is answered once", () => {
  it("AC-IDEM-2: the same entry with a note, 10:15 to 10:30, one link and a next step sent twice under one key answers 201 twice with the same entry and step ids and adds 0 rows the second time", async () => {
    const w = await world();
    const note = "Σημείωση που αποθηκεύεται μία φορά (δοκιμή)";
    const request = {
      occurredOn: TODAY, startTime: "10:15", endTime: "10:30", kind: "call", note, billable: true,
      links: ["https://example.test/dikografo"],
      nextStep: { title: "Επόμενο βήμα μίας καταγραφής", ownerPersonId: w.np.id, dueOn: "2026-12-21" },
    };
    const key = keyOf("idem2-create");
    const rowCounts = async () => ({
      events: await count("events"), links: await count("event_links"), steps: await count("actions"),
      audit: w.app.recordedAudit?.entries.length ?? 0,
    });

    const first = await keyed(w.app, "mt", "POST", `/matters/${w.matterId}/events`, request, key);
    expect(first.statusCode).toBe(201);
    const afterFirst = await rowCounts();
    const second = await keyed(w.app, "mt", "POST", `/matters/${w.matterId}/events`, request, key);
    expect(second.statusCode).toBe(201);

    const created = body<{ event: { id: string }; nextStep: { id: string } | null }>(first);
    const again = body<{ event: { id: string }; nextStep: { id: string } | null }>(second);
    expect(again.event.id, "the same entry id").toBe(created.event.id);
    expect(again.nextStep?.id, "the same step id").toBe(created.nextStep?.id);
    expect(second.body, "equal bodies").toBe(first.body);
    expect(await rowCounts(), "the second request added 0 rows to events, event_links, actions and the audit log").toEqual(afterFirst);
    expect(await count("events", "matter_id = $1 and note = $2", [w.matterId, note]), "exactly one entry with that note").toBe(1);
    expect(await count("event_links", "event_id = $1", [created.event.id]), "with one link").toBe(1);
    expect(await count("actions", "matter_id = $1 and title = $2", [w.matterId, "Επόμενο βήμα μίας καταγραφής"]), "and one new step").toBe(1);
  });
});

describe("AC-IDEM-3: one key, one request; malformed keys; routes that ignore the header", () => {
  it("AC-IDEM-3: the same key with another body, another step or another person, on the entry route, malformed, absent or on a route that is not idempotent", async () => {
    await expectIdempotencyTable();
    const w = await world();
    const s1 = await openStep(w);
    const s2 = await openStep(w);
    const s3 = await openStep(w);
    const key = keyOf("idem3-shared");
    const first = await keyed(w.app, "mt", "POST", `/actions/${s1}/quick-time`, quick(15), key);
    expect(first.statusCode, "the key is stored by MT's first request").toBe(200);

    const writes = async () => ({
      events: await count("events"), audit: w.app.recordedAudit?.entries.length ?? 0, stored: (await storedRows()).length,
    });

    // The first two requests: the same key for another request answers 409 and writes nothing.
    const before = await writes();
    const otherMinutes = await keyed(w.app, "mt", "POST", `/actions/${s1}/quick-time`, quick(30), key);
    const otherStep = await keyed(w.app, "mt", "POST", `/actions/${s2}/quick-time`, quick(15), key);
    for (const [name, res] of [["30 minutes on S1", otherMinutes], ["15 minutes on S2", otherStep]] as const) {
      expect(res.statusCode, name).toBe(409);
      expect(problemOf(res).code, name).toBe("idempotency.key-reused");
    }
    expect(await writes(), "the two refused requests wrote nothing").toEqual(before);
    expect((await quickEntries(s1)).map((e) => e.minutes), "S1 still holds 15 minutes").toEqual([15]);
    expect(await quickEntries(s2), "S2 holds nothing").toEqual([]);

    // Another person under the same text is another key.
    const byNp = await keyed(w.app, "np", "POST", `/actions/${s1}/quick-time`, quick(15), key);
    expect(byNp.statusCode, "NP's request with the text of MT's key").toBe(200);
    expect(minutesOf(byNp)).toBe(15);
    expect((await quickEntries(s1)).map((e) => `${e.author_person_id === w.np.id ? "np" : "mt"}:${e.minutes}`).sort()).toEqual(["mt:15", "np:15"]);

    // The other route with the same text is another key.
    const entry = await keyed(
      w.app, "mt", "POST", `/matters/${w.matterId}/events`,
      { occurredOn: TODAY, kind: "note", note: "Σημείωση με το κλειδί μιας άλλης διαδρομής", billable: true }, key,
    );
    expect(entry.statusCode, "the same text on the entry route").toBe(201);

    // Malformed keys: 400 and nothing written.
    const beforeMalformed = await writes();
    const malformed = [
      ["a key of 15 characters", "a".repeat(15)],
      ["a key of 65 characters", "a".repeat(65)],
      ["a key with a space", "abcdefgh ijklmnopqrst"],
    ] as const;
    for (const [name, value] of malformed) {
      const res = await keyed(w.app, "mt", "POST", `/actions/${s1}/quick-time`, quick(15), value);
      expect(res.statusCode, name).toBe(400);
      expect(problemOf(res).code, name).toBe("idempotency.key-invalid");
    }
    expect(await writes(), "the three malformed keys wrote nothing").toEqual(beforeMalformed);

    // Without the header every request is a new write.
    for (let i = 0; i < 2; i += 1) {
      expect((await call(w.app, "mt", "POST", `/actions/${s1}/quick-time`, quick(15))).statusCode).toBe(200);
    }
    const mine = (await quickEntries(s1)).filter((e) => e.author_person_id === w.mt.id);
    expect(mine.map((e) => e.minutes), "MT's entry on S1: 15 under the key and 2 x 15 without it").toEqual([45]);

    // A route that is not marked idempotent ignores the header and stores no row.
    const storedBefore = (await storedRows()).length;
    const complete = await keyed(w.app, "mt", "POST", `/actions/${s3}/complete`, undefined, "a".repeat(15));
    expect(complete.statusCode, "the completion ignores a key of 15 characters").toBe(200);
    expect((await storedRows()).length, "and stores no row").toBe(storedBefore);
    expect(await storedRows("a".repeat(15))).toEqual([]);
  });
});

describe("AC-IDEM-4: a refused request stores nothing; two at once write once", () => {
  it("AC-IDEM-4: a completed step answers 409 action.done under K1 and, once reopened, 200 under the same key; two requests under K2 at the same moment answer 200 with equal bodies and one quick_time row", async () => {
    const w = await world();
    const done = await insertStep(w.practiceId, {
      matterId: w.matterId, ownerPersonId: w.mt.id, title: "Ολοκληρωμένο βήμα της διπλής αποστολής", dueOn: "2026-12-10", status: "done", doneBy: w.mt.id,
    });
    const open = await openStep(w);
    const k1 = keyOf("idem4-refused");
    const k2 = keyOf("idem4-parallel");

    const refused = await keyed(w.app, "mt", "POST", `/actions/${done}/quick-time`, quick(15), k1);
    expect(refused.statusCode).toBe(409);
    expect(problemOf(refused).code).toBe("action.done");
    expect(await quickEntries(done), "a refused request writes nothing").toEqual([]);
    expect((await call(w.app, "mt", "POST", `/actions/${done}/reopen`)).statusCode, "the step is reopened").toBe(200);
    const retried = await keyed(w.app, "mt", "POST", `/actions/${done}/quick-time`, quick(15), k1);
    expect(retried.statusCode, "the same key again, because the refusal stored nothing").toBe(200);
    expect(minutesOf(retried)).toBe(15);

    const auditBefore = quickAudit(w).filter((row) => row.entityId === open).length;
    const [a, b] = await Promise.all([
      keyed(w.app, "mt", "POST", `/actions/${open}/quick-time`, quick(15), k2),
      keyed(w.app, "mt", "POST", `/actions/${open}/quick-time`, quick(15), k2),
    ]);
    expect([a.statusCode, b.statusCode], "both answer 200").toEqual([200, 200]);
    expect(b.body, "equal bodies").toBe(a.body);
    expect((await quickEntries(open)).map((e) => e.minutes), "the quick entry holds 15 minutes").toEqual([15]);
    expect(quickAudit(w).filter((row) => row.entityId === open).length - auditBefore, "one quick_time row for the step").toBe(1);
  });
});

describe("AC-IDEM-5: 24 hours on the database clock", () => {
  it("AC-IDEM-5: an answer stored 25 hours ago is taken over by one of two requests at once (30 minutes, not 45), one stored 23 hours ago is replayed, and the cleanup job deletes the row of 25 hours and keeps the row of 23", async () => {
    await expectIdempotencyTable();
    const w = await world();
    const stepOld = await openStep(w);
    const stepNew = await openStep(w);
    const kOld = keyOf("idem5-old");
    const kNew = keyOf("idem5-new");
    const sendOld = () => keyed(w.app, "mt", "POST", `/actions/${stepOld}/quick-time`, quick(15), kOld);
    const sendNew = () => keyed(w.app, "mt", "POST", `/actions/${stepNew}/quick-time`, quick(15), kNew);
    const age = (key: string, hours: number) =>
      sql(`update idempotency_keys set created_at = now() - make_interval(hours => $2::int) where key = $1`, [key, hours]);

    const storedOld = await sendOld();
    const storedNew = await sendNew();
    expect([storedOld.statusCode, storedNew.statusCode]).toEqual([200, 200]);
    await age(kOld, 25);
    await age(kNew, 23);

    // The request of the key that is 25 hours old, twice at the same moment.
    const [a, b] = await Promise.all([sendOld(), sendOld()]);
    expect([a.statusCode, b.statusCode], "both answer 200").toEqual([200, 200]);
    expect(b.body, "equal bodies").toBe(a.body);
    expect(minutesOf(a), "they report 30 minutes").toBe(30);
    expect((await quickEntries(stepOld)).map((e) => e.minutes), "the quick entry holds 30 minutes and not 45").toEqual([30]);
    const oldRows = await sql<{ fresh: boolean }>(`select created_at > now() - interval '1 minute' as fresh from idempotency_keys where key = $1`, [kOld]);
    expect(oldRows, "exactly one row for the key, with a created_at of the present").toEqual([{ fresh: true }]);

    // The key that is 23 hours old is still the stored answer.
    const auditBefore = quickAudit(w).length;
    const replay = await sendNew();
    expect(replay.statusCode).toBe(200);
    expect(replay.body, "the stored body").toBe(storedNew.body);
    expect(minutesOf(replay), "which reports 15 minutes").toBe(15);
    expect((await quickEntries(stepNew)).map((e) => e.minutes), "and adds nothing").toEqual([15]);
    expect(quickAudit(w).length, "no audit row").toBe(auditBefore);

    // The hourly job deletes by the same limit.
    const stepA = await openStep(w);
    const stepB = await openStep(w);
    const kA = keyOf("idem5-job-25h");
    const kB = keyOf("idem5-job-23h");
    expect((await keyed(w.app, "mt", "POST", `/actions/${stepA}/quick-time`, quick(15), kA)).statusCode).toBe(200);
    expect((await keyed(w.app, "mt", "POST", `/actions/${stepB}/quick-time`, quick(15), kB)).statusCode).toBe(200);
    await age(kA, 25);
    await age(kB, 23);
    const job = w.app.jobs.list().find((j) => j.name === "idempotency.cleanup");
    expect(job, "the idempotency module registers the job idempotency.cleanup").toBeDefined();
    await job?.handler();
    expect(await storedRows(kA), "the row aged 25 hours is deleted").toEqual([]);
    expect((await storedRows(kB)).length, "the row aged 23 hours is kept").toBe(1);
  });
});
