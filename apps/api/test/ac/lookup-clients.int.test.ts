// Wave 2 acceptance tests of the lookup palette's API, the duplicate hint and creating and editing clients (SPEC §4.7,
// §5, §5.2, §7). Seeded data on the reference day; callers are fake sessions chosen by header.
import { afterEach, describe, expect, it } from "vitest";
import { normalizeGreek } from "@nomodesk/shared";
import type { TestApp } from "../helpers/index.js";
import { count, insertMatter, REFERENCE_DAY, sql } from "../helpers/ac/office.js";
import {
  body, call, categoryIdByName, clientIdByShortName, errorPaths, insertClientNamed, problemOf, seededWorld,
} from "../helpers/ac/wave2.js";

let app: TestApp | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

interface LookupBody {
  mode?: string;
  businessDate?: string;
  clients: Array<{ id: string; name: string; shortName: string | null; activeMatterCount: number; archivedMatterCount: number }>;
  matters: Array<{
    code: string;
    status: string;
    nextStep: { dueOn: string | null; chainPosition?: number | null; chainLength?: number | null } | null;
  }>;
}

describe("AC-LOOKUP-4: the lookup with an empty query", () => {
  it("AC-LOOKUP-4: recent clients are those with the latest entries and the matters are those with steps overdue or due today, earliest first then by code", async () => {
    const world = await seededWorld();
    app = world.app;

    const res = await call(app, "mt", "GET", "/lookup?q=");
    expect(res.statusCode).toBe(200);
    const lookup = body<LookupBody>(res);
    expect(lookup.clients.map((c) => c.shortName)).toEqual(["ΒΟΡΤΥΠ", "Ραφαηλίδης", "Κουτσογιάννη", "Τεχνοδομή"]);
    expect(lookup.matters.map((m) => m.code)).toEqual(["Φ-2026/041", "Φ-2026/049", "Φ-2026/033", "Φ-2026/038"]);
  });
});

describe("AC-LOOKUP-5: the lookup with a typed query", () => {
  it("AC-LOOKUP-5: \"βορ\" lists ΒΟΡΤΥΠ first with its counts, then matters with codes and next steps, active before archived", async () => {
    const world = await seededWorld();
    app = world.app;

    const res = await call(app, "mt", "GET", `/lookup?q=${encodeURIComponent("βορ")}`);
    expect(res.statusCode).toBe(200);
    const lookup = body<LookupBody>(res);
    expect(lookup.clients[0]).toMatchObject({ shortName: "ΒΟΡΤΥΠ", activeMatterCount: 2, archivedMatterCount: 2 });
    const byCode = new Map(lookup.matters.map((m) => [m.code, m]));
    expect(byCode.get("Φ-2026/041")?.nextStep?.dueOn).toBe("2026-12-11");
    expect(byCode.get("Φ-2026/057")?.nextStep?.dueOn).toBe("2026-12-14");
    const statuses = lookup.matters.map((m) => m.status);
    expect(statuses, "active matters come before archived ones").toEqual([...statuses].sort((a, b) => (a === b ? 0 : a === "active" ? -1 : 1)));
  });
});

describe("AC-LOOKUP-8: the lookup limits, matching and audit", () => {
  it("AC-LOOKUP-8: five clients and six active-first matters for a common word, a matter by code, a client by unaccented final-sigma-free text, 400 for 101 characters, and audit rows with the query length only", async () => {
    const world = await seededWorld();
    app = world.app;
    const categoryId = await categoryIdByName("Ενοχικό");
    const clientIds: string[] = [];
    for (let n = 1; n <= 8; n += 1) clientIds.push(await insertClientNamed(world.practiceId, world.mt.id, `Test Client ${n}`));
    // 9 matters (3 archived) spread over the 8 clients; the active ones are opened on later days the higher their number.
    for (let n = 1; n <= 9; n += 1) {
      const archived = n > 6;
      await insertMatter(world.practiceId, {
        clientId: clientIds[(n - 1) % 8] as string,
        categoryId,
        leadPersonId: world.mt.id,
        code: `Φ-2026/${100 + n}`,
        title: `Test matter ${n}`,
        status: archived ? "archived" : "active",
        openedOn: archived ? `2026-01-0${n - 6}` : `2026-11-0${n}`,
        closedOn: archived ? "2026-06-30" : null,
      });
    }
    const audit = app.recordedAudit!;

    audit.clear();
    const common = await call(app, "mt", "GET", "/lookup?q=test");
    expect(common.statusCode).toBe(200);
    const commonBody = body<LookupBody>(common);
    expect(commonBody.clients.map((c) => c.name)).toEqual(["Test Client 1", "Test Client 2", "Test Client 3", "Test Client 4", "Test Client 5"]);
    expect(commonBody.matters.map((m) => m.code)).toEqual([
      "Φ-2026/106", "Φ-2026/105", "Φ-2026/104", "Φ-2026/103", "Φ-2026/102", "Φ-2026/101",
    ]);
    expect(commonBody.matters.every((m) => m.status === "active")).toBe(true);
    expect(audit.entries).toHaveLength(1);

    audit.clear();
    const byCode = await call(app, "mt", "GET", "/lookup?q=033");
    expect(byCode.statusCode).toBe(200);
    expect(body<LookupBody>(byCode).matters.map((m) => m.code)).toEqual(["Φ-2026/033"]);
    expect(audit.entries).toHaveLength(1);

    audit.clear();
    const byClient = await call(app, "mt", "GET", `/lookup?q=${encodeURIComponent("ραφαηλιδησ")}`);
    expect(byClient.statusCode).toBe(200);
    expect(body<LookupBody>(byClient).clients[0]?.name).toBe("Κωνσταντίνος Ραφαηλίδης");
    expect(audit.entries).toHaveLength(1);

    expect((await call(app, "mt", "GET", `/lookup?q=${encodeURIComponent("α".repeat(101))}`)).statusCode).toBe(400);

    // Every lookup is one audited view whose meta holds the query's length and nothing of its text.
    for (const query of ["test", "033", "ραφαηλιδησ"]) {
      audit.clear();
      await call(app, "mt", "GET", `/lookup?q=${encodeURIComponent(query)}`);
      expect(audit.entries, `${query}: one audit row`).toHaveLength(1);
      const row = audit.entries[0]!;
      expect(row).toMatchObject({ action: "view", entityType: "lookup", actorPersonId: world.mt.id });
      expect(Object.values(row.meta ?? {}), `${query}: the length of the query is recorded`).toContain(query.length);
      expect(JSON.stringify(row.meta ?? {}), `${query}: the text of the query is not`).not.toContain(query);
    }
  });
});

describe("AC-LOOKUP-9: business date and chain position in the lookup", () => {
  it("AC-LOOKUP-9: the empty lookup carries businessDate and every next step carries its chain position and length, null for a standalone step", async () => {
    const world = await seededWorld();
    app = world.app;

    const res = await call(app, "mt", "GET", "/lookup");
    expect(res.statusCode).toBe(200);
    const lookup = body<LookupBody>(res);
    expect(lookup.businessDate).toBe(REFERENCE_DAY);
    const nextSteps = lookup.matters.flatMap((m) => (m.nextStep ? [m.nextStep] : []));
    expect(nextSteps.length).toBeGreaterThan(0);
    for (const step of nextSteps) {
      expect(step).toHaveProperty("chainPosition");
      expect(step).toHaveProperty("chainLength");
    }
    const of033 = lookup.matters.find((m) => m.code === "Φ-2026/033")?.nextStep;
    expect(of033).toMatchObject({ chainPosition: 4, chainLength: 6 });
    const of041 = lookup.matters.find((m) => m.code === "Φ-2026/041")?.nextStep;
    expect(of041).toMatchObject({ chainPosition: null, chainLength: null });
  });
});

describe("AC-CLIENT-3: the possible-duplicate hint", () => {
  it("AC-CLIENT-3: a reversed name with a prefix finds the client, a short name finds ΒΟΡΤΥΠ and an unknown name finds nothing", async () => {
    const world = await seededWorld();
    app = world.app;
    const names = async (name: string) => {
      const res = await call(app!, "mt", "GET", `/clients/duplicates?name=${encodeURIComponent(name)}`);
      expect(res.statusCode, name).toBe(200);
      return body<{ clients: Array<{ name: string }> }>(res).clients.map((c) => c.name);
    };

    expect(await names("ραφαηλιδησ κων")).toEqual(["Κωνσταντίνος Ραφαηλίδης"]);
    expect(await names("ΒΟΡΤ")).toEqual(["Βορειοελλαδική Τυποποίηση Τροφίμων Α.Ε."]);
    expect(await names("Ζερβός")).toEqual([]);
  });
});

describe("AC-NEWC-1: creating a client", () => {
  it("AC-NEWC-1: a client created with only a name is a natural person with a derived short name and an empty card", async () => {
    const world = await seededWorld();
    app = world.app;
    const before = await count("clients");

    const res = await call(app, "np", "POST", "/clients", { name: "Ελπίδα Νικολαΐδου" });
    expect(res.statusCode).toBe(201);
    const client = body<{ id: string; name: string; type: string; shortName: string | null }>(res);
    expect(client).toMatchObject({ name: "Ελπίδα Νικολαΐδου", type: "natural", shortName: "Νικολαΐδου" });
    expect(await count("clients")).toBe(before + 1);
    const stored = await sql<{ name_search: string; created_by: string }>(`select name_search, created_by from clients where id = $1`, [client.id]);
    expect(stored[0]).toEqual({ name_search: normalizeGreek("Ελπίδα Νικολαΐδου"), created_by: world.np.id });

    const card = await call(app, "np", "GET", `/clients/${client.id}`);
    expect(card.statusCode).toBe(200);
    expect(body<{ activeMatters: unknown[]; archivedMatters: unknown[] }>(card)).toMatchObject({ activeMatters: [], archivedMatters: [] });
  });
});

describe("AC-NEWC-6: editing a client", () => {
  it("AC-NEWC-6: a changed phone is stored, an ΑΦΜ of 8 digits and an unknown field are refused and change nothing", async () => {
    const world = await seededWorld();
    app = world.app;
    const clientId = await clientIdByShortName("ΑΡΓΩ");
    const taxIdBefore = (await sql<{ tax_id: string | null }>(`select tax_id from clients where id = $1`, [clientId]))[0]?.tax_id ?? null;

    const ok = await call(app, "np", "PATCH", `/clients/${clientId}`, { phone: "2310 999 000" });
    expect(ok.statusCode).toBe(200);
    expect(body<{ phone: string | null }>(ok).phone).toBe("2310 999 000");
    expect((await sql<{ phone: string | null }>(`select phone from clients where id = $1`, [clientId]))[0]?.phone).toBe("2310 999 000");

    const shortTaxId = await call(app, "np", "PATCH", `/clients/${clientId}`, { taxId: "12345678" });
    expect(shortTaxId.statusCode).toBe(400);
    expect(errorPaths(shortTaxId)).toContain("taxId");
    expect((await sql<{ tax_id: string | null }>(`select tax_id from clients where id = $1`, [clientId]))[0]?.tax_id ?? null).toBe(taxIdBefore);

    const unknownKey = await call(app, "np", "PATCH", `/clients/${clientId}`, { phone: "2310 111 111", rating: 5 });
    expect(unknownKey.statusCode).toBe(400);
    expect(problemOf(unknownKey).code).toBeTruthy();
    expect((await sql<{ phone: string | null }>(`select phone from clients where id = $1`, [clientId]))[0]?.phone).toBe("2310 999 000");
  });

  it("AC-NEWC-6: a client of another practice answers 404 and is not changed, while the same edit on an own client works", async () => {
    const world = await seededWorld();
    app = world.app;
    const own = await clientIdByShortName("ΑΡΓΩ");
    const foreign = await sql<{ id: string }>(`insert into practices (name) values ('Άλλο γραφείο δοκιμής') returning id`);
    const foreignPractice = (foreign[0] as { id: string }).id;
    const person = await sql<{ id: string }>(
      `insert into people (practice_id, kind, full_name, initials, active) values ($1, 'user', 'Ξένος Δικηγόρος', 'ΞΔ', true) returning id`,
      [foreignPractice],
    );
    const foreignClient = await insertClientNamed(foreignPractice, (person[0] as { id: string }).id, "Ξένος Πελάτης Δοκιμής Α.Ε.");

    expect((await call(app, "np", "PATCH", `/clients/${own}`, { phone: "2310 000 000" })).statusCode).toBe(200);
    const res = await call(app, "np", "PATCH", `/clients/${foreignClient}`, { phone: "2310 000 000" });
    expect(res.statusCode).toBe(404);
    expect((await sql<{ phone: string | null }>(`select phone from clients where id = $1`, [foreignClient]))[0]?.phone ?? null).toBeNull();
  });
});
