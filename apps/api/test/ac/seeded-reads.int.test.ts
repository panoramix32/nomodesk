// Wave 1 acceptance tests of the read API over the demo data (SPEC §4, §7, §9): matter page, client card, register,
// Σήμερα and the audit rows they leave. The demo seed is applied through its entry point (`seedDemo`); callers are
// fake sessions of the seeded people; the audit recorder is the in-memory RecordingAudit unless a test forces it to fail.
import { afterEach, describe, expect, it } from "vitest";
import { asPerson, createTestApp, truncateAll, type TestApp } from "../helpers/index.js";
import { count, matterByCode, NAMES, personByName, seedDemo, sql, vortypClient } from "../helpers/ac/office.js";

let app: TestApp | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

async function seededAs(name: string): Promise<{ person: Awaited<ReturnType<typeof personByName>>; app: TestApp }> {
  await truncateAll();
  await seedDemo();
  const person = await personByName(name);
  app = await createTestApp({ sessionResolver: asPerson(person) });
  return { person, app };
}

describe("AC-PERM-3: reading is open to every user", () => {
  it("AC-PERM-3: a user who is not among the people of Φ-2026/057 gets 200 with the full matter page and client card", async () => {
    const { person, app: api } = await seededAs(NAMES.np);
    const matter = await matterByCode("Φ-2026/057");
    expect(await count("matter_people", "matter_id = $1 and person_id = $2", [matter.id, person.id]), "NP is not on the matter").toBe(0);

    const page = await api.inject({ method: "GET", url: `/matters/${matter.id}` });
    expect(page.statusCode).toBe(200);
    const pageBody = page.json() as { matter: { code: string; title: string }; people: unknown[]; chains: unknown[] };
    expect(pageBody.matter.code).toBe("Φ-2026/057");
    expect(pageBody.matter.title).toBe(matter.title);
    expect(pageBody.people.length).toBeGreaterThan(0);

    const card = await api.inject({ method: "GET", url: `/clients/${matter.clientId}` });
    expect(card.statusCode).toBe(200);
    const cardBody = card.json() as { client: { id: string; name: string }; activeMatters: Array<{ code: string }> };
    expect(cardBody.client.id).toBe(matter.clientId);
    expect(cardBody.activeMatters.map((m) => m.code)).toContain("Φ-2026/057");
  });
});

describe("AC-MATTER-4: billable time on the matter page", () => {
  it("AC-MATTER-4: the matter page of Φ-2026/041 reports 530 billable minutes over 6 events", async () => {
    const { app: api } = await seededAs(NAMES.np);
    const matter = await matterByCode("Φ-2026/041");
    const res = await api.inject({ method: "GET", url: `/matters/${matter.id}` });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { time: { billableMinutes: number; eventCount: number } };
    expect(body.time.billableMinutes).toBe(530);
    expect(body.time.eventCount).toBe(6);
  });
});

describe("AC-AUDIT-3: detail reads are audited", () => {
  it("AC-AUDIT-3: the client card, the matter page and a timeline page each add exactly one read row with ids, IP and request id and no names in meta", async () => {
    const { person, app: api } = await seededAs(NAMES.np);
    const client = await vortypClient();
    const matter = await matterByCode("Φ-2026/041");
    const notes = (await sql<{ note: string }>(`select note from events where matter_id = $1 and note is not null`, [matter.id])).map((r) => r.note);
    const forbidden = [client.name, matter.title, ...notes].filter((text) => text.length > 0);
    const ip = "198.51.100.23";
    const audit = api.recordedAudit!;

    const cases = [
      { name: "client card", url: `/clients/${client.id}`, entityType: "client" as string | null, entityId: client.id as string | null, matterId: null as string | null },
      { name: "matter page", url: `/matters/${matter.id}`, entityType: "matter", entityId: matter.id, matterId: matter.id },
      { name: "timeline page", url: `/matters/${matter.id}/events`, entityType: null, entityId: null, matterId: matter.id },
    ];
    for (const c of cases) {
      audit.clear();
      const res = await api.inject({ method: "GET", url: c.url, remoteAddress: ip });
      expect(res.statusCode, c.name).toBe(200);
      expect(audit.entries, `${c.name}: one audit row`).toHaveLength(1);
      const row = audit.entries[0]!;
      expect(row.actorPersonId, c.name).toBe(person.id);
      expect(row.action, c.name).toBe("read");
      expect(row.clientId, c.name).toBe(client.id);
      expect(row.matterId ?? null, c.name).toBe(c.matterId);
      expect(row.ip, c.name).toBe(ip);
      expect(row.requestId, c.name).toBeTruthy();
      if (c.entityType) expect(row.entityType, c.name).toBe(c.entityType);
      else expect(row.entityType, c.name).toBeTruthy();
      if (c.entityId) expect(row.entityId, c.name).toBe(c.entityId);
      const meta = JSON.stringify(row.meta ?? {});
      for (const text of forbidden) expect(meta, `${c.name}: meta holds no text of the record`).not.toContain(text);
    }
  });
});

describe("AC-AUDIT-4: aggregate views are audited", () => {
  it("AC-AUDIT-4: Σήμερα and Φάκελοι each add exactly one view row with entity type today or register", async () => {
    const { person, app: api } = await seededAs(NAMES.np);
    const audit = api.recordedAudit!;
    for (const c of [{ url: "/today", entityType: "today" }, { url: "/register", entityType: "register" }]) {
      audit.clear();
      const res = await api.inject({ method: "GET", url: c.url });
      expect(res.statusCode, c.url).toBe(200);
      expect(audit.entries, `${c.url}: one audit row`).toHaveLength(1);
      expect(audit.entries[0]).toMatchObject({ actorPersonId: person.id, action: "view", entityType: c.entityType });
    }
  });
});

describe("AC-AUDIT-6: reads fail closed", () => {
  it("AC-AUDIT-6: when the audit insert fails the client card answers 500 and returns no client data", async () => {
    const { app: api } = await seededAs(NAMES.np);
    const client = await vortypClient();
    api.recordedAudit!.fail();

    const res = await api.inject({ method: "GET", url: `/clients/${client.id}` });
    expect(res.statusCode).toBe(500);
    expect(res.headers["content-type"]).toContain("application/problem+json");
    const secrets = [client.name, client.contactName, client.phone, client.email, client.taxId].filter(
      (value): value is string => typeof value === "string" && value.length > 0,
    );
    expect(secrets.length).toBeGreaterThan(0);
    for (const secret of secrets) expect(res.body).not.toContain(secret);
  });
});
