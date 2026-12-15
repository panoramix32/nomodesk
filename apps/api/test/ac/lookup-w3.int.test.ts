// Wave 3 acceptance test of the next step of a lookup client (SPEC §4.7, §5.4): the earliest dated open step among the
// client's active matters, null without one; the matters of the answer and the one audit row per request do not change.
// Seeded data on the reference day.
import { afterEach, describe, expect, it } from "vitest";
import type { TestApp } from "../helpers/index.js";
import { sql } from "../helpers/ac/office.js";
import { body, call, clientIdByShortName, seededWorld } from "../helpers/ac/wave2.js";

let app: TestApp | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

interface Step {
  id: string;
  matterCode: string;
  dueOn: string | null;
  chainPosition: number | null;
}
interface LookupBody {
  clients: Array<{ id: string; shortName: string | null; name: string; nextStep?: Step | null }>;
  matters: Array<{ code: string; clientId: string; status: string; nextStep: Step | null }>;
}

describe("AC-LOOKUP-10: the next step on a lookup client", () => {
  it("AC-LOOKUP-10: ΒΟΡΤΥΠ carries the next step of Φ-2026/041, Τσολάκης who has no active matter carries null, the matters are unchanged and each request adds one audit row", async () => {
    const world = await seededWorld();
    app = world.app;
    const audit = world.app.recordedAudit!;
    const vortyp = await clientIdByShortName("ΒΟΡΤΥΠ");
    const tsolakis = (await sql<{ id: string }>(`select id from clients where name = 'Ευστάθιος Τσολάκης'`))[0]?.id as string;
    expect(tsolakis, "the seed holds Τσολάκης").toBeDefined();

    audit.clear();
    const first = await call(app, "mt", "GET", `/lookup?q=${encodeURIComponent("βορ")}`);
    expect(first.statusCode).toBe(200);
    expect(audit.entries, "one audit row for the first request").toHaveLength(1);
    const byVortyp = body<LookupBody>(first);
    const client = byVortyp.clients.find((c) => c.id === vortyp);
    expect(client, "ΒΟΡΤΥΠ is listed").toBeDefined();
    const matter041 = byVortyp.matters.find((m) => m.code === "Φ-2026/041");
    expect(matter041?.nextStep?.dueOn, "the matter's own next step").toBe("2026-12-11");
    expect(client?.nextStep, "the client's next step is the step of Φ-2026/041").toMatchObject({
      matterCode: "Φ-2026/041", dueOn: "2026-12-11", chainPosition: null,
    });
    expect(client?.nextStep).toEqual(matter041?.nextStep);

    // The matters of the answer: each next step is the earliest dated open step of its matter, archived matters have none.
    for (const matter of byVortyp.matters.filter((m) => m.clientId === vortyp)) {
      const due = await sql<{ due_on: string | null }>(
        `select min(a.due_on)::text as due_on from actions a join matters m on m.id = a.matter_id
          where m.code = $1 and m.status = 'active' and a.status = 'open' and a.due_on is not null`,
        [matter.code],
      );
      expect(matter.nextStep?.dueOn ?? null, `next step of ${matter.code}`).toBe(due[0]?.due_on ?? null);
    }

    audit.clear();
    const second = await call(app, "mt", "GET", `/lookup?q=${encodeURIComponent("τσολάκης")}`);
    expect(second.statusCode).toBe(200);
    expect(audit.entries, "one audit row for the second request").toHaveLength(1);
    const byTsolakis = body<LookupBody>(second);
    const listed = byTsolakis.clients.find((c) => c.id === tsolakis);
    expect(listed, "Τσολάκης is listed").toBeDefined();
    expect(listed?.nextStep, "no active matter, no next step").toBeNull();
    const ownMatters = byTsolakis.matters.filter((m) => m.clientId === tsolakis);
    const stored = await sql<{ n: string }>(`select count(*)::text as n from matters where client_id = $1`, [tsolakis]);
    expect(ownMatters, "his matters are listed as before").toHaveLength(Number(stored[0]?.n ?? 0));
    for (const matter of ownMatters) expect(matter.nextStep, `${matter.code} has no next step`).toBeNull();
  });
});
