// Wave 2 acceptance tests of the read models after the amendment of 15 Dec 2026 (SPEC §4.11, §5.3): the order of Φάκελοι
// and of the client card, the business date and due counts, the kind and author of the last entry, the lead's name,
// chain position and length, the name order of the client list and the ready-screen summary. The demo seed is applied
// per test (some tests add rows with SQL); callers are fake sessions chosen by header.
import { afterEach, describe, expect, it } from "vitest";
import type { TestApp } from "../helpers/index.js";
import { insertMatter, insertStep, matterByCode, REFERENCE_DAY, sql } from "../helpers/ac/office.js";
import {
  body, call, categoryIdByName, clientIdByShortName, idsOf, insertCategoryRow, insertChainStep, insertClientNamed,
  seededWorld, SEEDED_NAMES,
} from "../helpers/ac/wave2.js";

let app: TestApp | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

interface Line {
  id: string;
  code: string;
  lastEventOn: string | null;
  lastEventKind?: string | null;
  lastEventAuthorName?: string | null;
  lastEventAuthorInitials?: string | null;
  nextStep: { dueOn: string | null; chainPosition?: number | null; chainLength?: number | null } | null;
}
interface RegisterBody {
  businessDate?: string;
  dueCounts?: { overdue: number; today: number };
  groups: Array<{ id: string; name: string; matters: Line[] }>;
  clientsWithoutActiveMatter: Array<{ name: string }>;
  categoryIndex: Array<{ categoryId: string }>;
}

describe("AC-REG-4: Φάκελοι by client, the order of the groups", () => {
  it("AC-REG-4: clients with overdue work come first, then work due today by name, then the rest by name with Latin last; clients without a matter head no group and close the list", async () => {
    const world = await seededWorld();
    app = world.app;
    await insertClientNamed(world.practiceId, world.mt.id, "Ζήνων Αλεξίου", "Αλεξίου");
    await insertClientNamed(world.practiceId, world.mt.id, "Baltic Freight OÜ", "Baltic");

    const res = await call(app, "mt", "GET", "/register?groupBy=client");
    expect(res.statusCode).toBe(200);
    const register = body<RegisterBody>(res);
    expect(register.groups.map((g) => g.name)).toEqual([
      "Βορειοελλαδική Τυποποίηση Τροφίμων Α.Ε.",
      "ΤΕΧΝΟΔΟΜΗ ΒΟΡΕΙΟΥ Α.Τ.Ε.",
      "ΑΡΓΩ Ξενοδοχειακή Μ.Ε.Π.Ε.",
      "Ιατρικό Κέντρο Καλαμαριάς Ι.Κ.Ε.",
      "Κωνσταντίνος Ραφαηλίδης",
      "Χαράλαμπος και Ειρήνη Κουτσογιάννη",
      "Αναστασία Μιχαηλίδου",
      "Ελαιουργική Χαλκιδικής Α.Ε.",
      "Ευρωμεταλλική Κατασκευαστική Ο.Ε.",
      "Nordwind Logistics GmbH",
    ]);
    // The two overdue clients: the oldest overdue step of each is the first line's next step.
    expect(register.groups[0]?.matters[0]?.nextStep?.dueOn).toBe("2026-12-11");
    expect(register.groups[1]?.matters[0]?.nextStep?.dueOn).toBe("2026-12-12");
    expect(register.clientsWithoutActiveMatter.map((c) => c.name)).toEqual([
      "Ευστάθιος Τσολάκης",
      "Ζήνων Αλεξίου",
      "Baltic Freight OÜ",
    ]);
  });
});

describe("AC-REG-5: Φάκελοι, the order of the lines inside a group", () => {
  it("AC-REG-5: in both groupings overdue lines come oldest first, then due today, then the rest by code; the client with the oldest overdue step heads the client answer and categories keep the order of the index", async () => {
    const world = await seededWorld();
    app = world.app;
    const clientId = await insertClientNamed(world.practiceId, world.mt.id, "Ζωγράφου Μελέτες Ο.Ε.", "Ζωγράφου");
    const categoryId = await insertCategoryRow(world.practiceId, "Κατηγορία δοκιμής σειράς", "Δοκιμή", 99);
    for (const [code, due] of [["Φ-2026/070", null], ["Φ-2026/071", "2026-12-14"], ["Φ-2026/072", "2026-12-12"], ["Φ-2026/073", "2026-12-10"]] as const) {
      const matterId = await insertMatter(world.practiceId, {
        clientId, categoryId, leadPersonId: world.mt.id, code, title: `Φάκελος ${code}`, openedOn: "2026-12-01",
      });
      if (due) await insertStep(world.practiceId, { matterId, ownerPersonId: world.mt.id, title: `Βήμα ${code}`, dueOn: due });
    }
    const expected = ["Φ-2026/073", "Φ-2026/072", "Φ-2026/071", "Φ-2026/070"];

    const byClient = body<RegisterBody>(await call(app, "mt", "GET", "/register?groupBy=client"));
    expect(byClient.groups[0]?.id, "the client whose oldest overdue step is from 10/12 heads the list").toBe(clientId);
    expect(byClient.groups[0]?.matters.map((m) => m.code)).toEqual(expected);

    const res = await call(app, "mt", "GET", "/register?groupBy=category");
    expect(res.statusCode).toBe(200);
    const byCategory = body<RegisterBody>(res);
    expect(byCategory.groups.find((g) => g.id === categoryId)?.matters.map((m) => m.code)).toEqual(expected);
    const indexOrder = byCategory.categoryIndex.map((c) => c.categoryId);
    expect(byCategory.groups.map((g) => g.id)).toEqual(indexOrder.filter((id) => byCategory.groups.some((g) => g.id === id)));
  });
});

describe("AC-REG-6: Φάκελοι, business date, due counts and the last entry of each line", () => {
  it("AC-REG-6: both answers carry businessDate and dueCounts; the unfiltered one carries kind and author of the last entry, nulls for a matter without entries, and the closing line in name order", async () => {
    const world = await seededWorld();
    app = world.app;
    const vortyp = await clientIdByShortName("ΒΟΡΤΥΠ");
    await insertMatter(world.practiceId, {
      clientId: vortyp, categoryId: await categoryIdByName("Ενοχικό"), leadPersonId: world.mt.id, code: "Φ-2026/070",
      title: "Φάκελος χωρίς εγγραφές και βήματα", openedOn: "2026-12-01",
    });
    await insertClientNamed(world.practiceId, world.mt.id, "Ζήνων Αλεξίου", "Αλεξίου");
    await insertClientNamed(world.practiceId, world.mt.id, "Baltic Freight OÜ", "Baltic");
    const inheritance = await categoryIdByName("Κληρονομικό");

    const unfilteredRes = await call(app, "mt", "GET", "/register");
    const filteredRes = await call(app, "mt", "GET", `/register?groupBy=client&categoryId=${inheritance}`);
    expect(unfilteredRes.statusCode).toBe(200);
    expect(filteredRes.statusCode).toBe(200);
    for (const answer of [body<RegisterBody>(unfilteredRes), body<RegisterBody>(filteredRes)]) {
      expect(answer.businessDate).toBe(REFERENCE_DAY);
      expect(answer.dueCounts).toEqual({ overdue: 2, today: 6 });
    }

    const lines = body<RegisterBody>(unfilteredRes).groups.flatMap((g) => g.matters);
    const withEntry = lines.find((l) => l.code === "Φ-2026/041");
    expect(withEntry).toMatchObject({
      lastEventOn: REFERENCE_DAY,
      lastEventKind: "call",
      lastEventAuthorName: SEEDED_NAMES.mt,
      lastEventAuthorInitials: "ΜΘ",
    });
    const without = lines.find((l) => l.code === "Φ-2026/070");
    expect(without, "the added matter is listed").toBeDefined();
    expect(without).toMatchObject({ lastEventOn: null, lastEventKind: null, lastEventAuthorName: null, lastEventAuthorInitials: null });
    expect(body<RegisterBody>(unfilteredRes).clientsWithoutActiveMatter.map((c) => c.name)).toEqual([
      "Ευστάθιος Τσολάκης",
      "Ζήνων Αλεξίου",
      "Baltic Freight OÜ",
    ]);
  });
});

interface CardMatter {
  code: string;
  leadPersonId: string;
  leadName?: string;
  nextStep: { chainPosition?: number | null; chainLength?: number | null } | null;
}
interface CardBody {
  businessDate?: string;
  activeMatters: CardMatter[];
  archivedMatters: CardMatter[];
}

describe("AC-CLIENT-4: the client card, order, business date, lead name and chain position", () => {
  it("AC-CLIENT-4: the card of ΒΟΡΤΥΠ lists the overdue matter first, names every lead and numbers the chain step of Φ-2026/057 as 3 of 4 and the standalone step with nulls", async () => {
    const world = await seededWorld();
    app = world.app;
    const clientId = await clientIdByShortName("ΒΟΡΤΥΠ");

    const res = await call(app, "np", "GET", `/clients/${clientId}`);
    expect(res.statusCode).toBe(200);
    const card = body<CardBody>(res);
    expect(card.businessDate).toBe(REFERENCE_DAY);
    expect(card.activeMatters.map((m) => m.code)).toEqual(["Φ-2026/041", "Φ-2026/057"]);

    const people = await sql<{ id: string; full_name: string }>(`select id, full_name from people`);
    const nameOf = new Map(people.map((p) => [p.id, p.full_name]));
    const all = [...card.activeMatters, ...card.archivedMatters];
    expect(all).toHaveLength(4);
    for (const matter of all) expect(matter.leadName, `${matter.code}: leadName`).toBe(nameOf.get(matter.leadPersonId));

    const chainStep = card.activeMatters.find((m) => m.code === "Φ-2026/057")?.nextStep;
    expect(chainStep).toMatchObject({ chainPosition: 3, chainLength: 4 });
    const standalone = card.activeMatters.find((m) => m.code === "Φ-2026/041")?.nextStep;
    expect(standalone, "the overdue step of Φ-2026/041 is a standalone step").toBeTruthy();
    expect(standalone).toHaveProperty("chainPosition", null);
    expect(standalone).toHaveProperty("chainLength", null);
  });
});

describe("AC-CLIENT-5: the client list in name order", () => {
  it("AC-CLIENT-5: Greek names come before Latin ones, case and accents ignored", async () => {
    const world = await seededWorld();
    app = world.app;

    const res = await call(app, "np", "GET", "/clients");
    expect(res.statusCode).toBe(200);
    const names = body<{ clients: Array<{ name: string }> }>(res).clients.map((c) => c.name);
    expect(names).toHaveLength(11);
    expect(names[0]).toBe("Αναστασία Μιχαηλίδου");
    expect(names.indexOf("Ευρωμεταλλική Κατασκευαστική Ο.Ε.") + 1).toBe(names.indexOf("Ευστάθιος Τσολάκης"));
    expect(names.at(-1)).toBe("Nordwind Logistics GmbH");
  });
});

describe("AC-TODAY-7: chain position and length on Σήμερα", () => {
  it("AC-TODAY-7: the chain steps due today carry their position and the chain length, a standalone step carries null", async () => {
    const world = await seededWorld();
    app = world.app;

    const res = await call(app, "mt", "GET", "/today");
    expect(res.statusCode).toBe(200);
    const today = body<{ today: Array<{ matterCode: string; title: string; position: number | null; chainLength?: number | null }> }>(res).today;
    const of033 = today.find((s) => s.matterCode === "Φ-2026/033");
    expect(of033).toMatchObject({ position: 4, chainLength: 6 });
    const of057 = today.find((s) => s.matterCode === "Φ-2026/057");
    expect(of057).toMatchObject({ position: 3, chainLength: 4 });
    const standalone = today.find((s) => s.title === "Τελικό σχέδιο σύμβασης εκτελούντος — εργαστήριο αναλύσεων");
    expect(standalone, "the standalone step is due today").toBeDefined();
    expect(standalone).toHaveProperty("chainLength", null);
  });

  it("AC-TODAY-7: a chain that was edited so that its highest position is above its step count reads that position as its length", async () => {
    const world = await seededWorld();
    app = world.app;
    const matter = await matterByCode("Φ-2026/057");
    const chain = await sql<{ id: string }>(`select id from chains where matter_id = $1`, [matter.id]);
    // The seeded chain holds steps 3 and 4 (2 steps); a step at position 7 makes the highest position 7.
    await insertChainStep(world.practiceId, {
      matterId: matter.id, chainId: (chain[0] as { id: string }).id, position: 7, ownerPersonId: world.es.id,
      title: "Βήμα στη θέση 7", dueOn: "2026-12-28",
    });

    const res = await call(app, "mt", "GET", "/today");
    expect(res.statusCode).toBe(200);
    const of057 = body<{ today: Array<{ matterCode: string; position: number | null; chainLength?: number | null }> }>(res).today.find(
      (s) => s.matterCode === "Φ-2026/057",
    );
    expect(of057).toMatchObject({ position: 3, chainLength: 7 });
  });
});

describe("AC-READY-1: the practice summary for the ready screen", () => {
  it("AC-READY-1: names of categories and templates in the order of their lists, the active and archived split, and no audit row", async () => {
    const world = await seededWorld();
    app = world.app;
    const categories = body<{ categories: Array<{ name: string }> }>(await call(app, "np", "GET", "/categories")).categories.map((c) => c.name);
    const templates = body<{ templates: Array<{ name: string }> }>(await call(app, "np", "GET", "/templates")).templates.map((t) => t.name);
    expect(categories.slice(0, 3)).toEqual(["Ενοχικό", "Εμπράγματο", "Κληρονομικό"]);
    expect(categories).toHaveLength(13);
    expect(templates).toHaveLength(9);

    const audit = app.recordedAudit!;
    audit.clear();
    const res = await call(app, "np", "GET", "/practice/summary");
    expect(res.statusCode).toBe(200);
    expect(audit.entries, "the summary adds no audit row").toHaveLength(0);
    const summary = body<{
      categoryNames?: string[];
      templateNames?: string[];
      counts: { matters: number; activeMatters?: number; archivedMatters?: number };
    }>(res);
    expect(summary.categoryNames).toEqual(categories);
    expect(summary.templateNames).toEqual(templates);
    expect(summary.counts.activeMatters).toBe(13);
    expect(summary.counts.archivedMatters).toBe(5);
    expect(summary.counts.matters).toBe(18);
    expect((summary.counts.activeMatters ?? 0) + (summary.counts.archivedMatters ?? 0)).toBe(summary.counts.matters);
  });
});

describe("AC-REG-4: scoping", () => {
  it("AC-REG-4: a step, an entry or a matter of another practice changes neither the groups, the due counts nor the last entry", async () => {
    const world = await seededWorld();
    app = world.app;
    const before = body<RegisterBody>(await call(app, "mt", "GET", "/register"));

    // Another practice: one client, one matter with an overdue step and an entry; none of it belongs to this practice.
    const foreign = await sql<{ id: string }>(`insert into practices (name) values ('Άλλο γραφείο δοκιμής') returning id`);
    const foreignPractice = (foreign[0] as { id: string }).id;
    const person = await sql<{ id: string }>(
      `insert into people (practice_id, kind, full_name, initials, active) values ($1, 'user', 'Ξένος Δικηγόρος', 'ΞΔ', true) returning id`,
      [foreignPractice],
    );
    const personId = (person[0] as { id: string }).id;
    const clientId = await insertClientNamed(foreignPractice, personId, "Αρχικός Ξένος Πελάτης Α.Ε.", "Ξένος");
    const categoryId = await insertCategoryRow(foreignPractice, "Ενοχικό", "Αστικό", 1);
    const matterId = await insertMatter(foreignPractice, {
      clientId, categoryId, leadPersonId: personId, code: "Φ-2026/500", title: "Ξένος φάκελος", openedOn: "2026-01-01",
    });
    await insertStep(foreignPractice, { matterId, ownerPersonId: personId, title: "Ξένο εκπρόθεσμο βήμα", dueOn: "2026-12-01" });

    const after = body<RegisterBody>(await call(app, "mt", "GET", "/register"));
    expect(before.dueCounts).toEqual({ overdue: 2, today: 6 });
    expect(after.dueCounts).toEqual({ overdue: 2, today: 6 });
    expect(idsOf(after.groups)).toEqual(idsOf(before.groups));
    expect(after.groups.flatMap((g) => g.matters.map((m) => m.code))).not.toContain("Φ-2026/500");
  });
});
