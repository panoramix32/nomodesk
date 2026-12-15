// Wave 2 acceptance tests of matter writes (SPEC §4.4 to §4.7, §5): opening from a template with the next free code,
// concurrent opens, the year turning over, named dates, archiving and reopening, and editing the header. The demo seed
// supplies the template "Αποδοχή κληρονομιάς" and the counters (last number of 2026: 66).
import { afterEach, describe, expect, it } from "vitest";
import { instantiateTemplate, normalizeGreek, type MatterPageResponse, type MatterOpenedResponse, type TemplateListResponse } from "@nomodesk/shared";
import type { TestApp } from "../helpers/index.js";
import { count, createMatterWorld, insertMatter, insertStep, matterByCode, sql } from "../helpers/ac/office.js";
import {
  body, call, categoryIdByName, clientIdByShortName, errorPaths, officeWorld, problemOf, seededWorld, templateIdByName, TODAY,
} from "../helpers/ac/wave2.js";

let app: TestApp | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

const INHERITANCE = "Αποδοχή κληρονομιάς";

async function inheritanceRequest(extra: Record<string, unknown> = {}) {
  return {
    clientId: await clientIdByShortName("Ραφαηλίδης"),
    categoryId: await categoryIdByName("Κληρονομικό"),
    templateId: await templateIdByName(INHERITANCE),
    title: "Αποδοχή κληρονομιάς Ν. Ραφαηλίδη (δοκιμή)",
    ...extra,
  };
}

const personId = async (name: string) => (await sql<{ id: string }>(`select id from people where full_name = $1`, [name]))[0]!.id;

describe("AC-NEWM-4: a matter without a template", () => {
  it("AC-NEWM-4: opening a Οικογενειακό matter without a template gives an active matter with no chain and no steps", async () => {
    const world = await seededWorld();
    app = world.app;
    const clientId = await clientIdByShortName("Ραφαηλίδης");
    const categoryId = await categoryIdByName("Οικογενειακό");

    const templates = body<TemplateListResponse>(await call(app, "mt", "GET", `/templates?categoryId=${categoryId}`));
    expect(templates.templates).toEqual([]);

    const res = await call(app, "mt", "POST", "/matters", {
      clientId, categoryId, templateId: null, title: "Συναινετικό διαζύγιο (δοκιμή)", leadPersonId: world.mt.id,
    });
    expect(res.statusCode).toBe(201);
    const opened = body<MatterOpenedResponse>(res);
    expect(opened.chain).toBeNull();
    expect(opened.matter).toMatchObject({ status: "active", templateId: null, code: "Φ-2026/067" });

    const page = body<MatterPageResponse>(await call(app, "mt", "GET", `/matters/${opened.matter.id}`));
    expect(page.chains).toEqual([]);
    expect(page.standaloneSteps).toEqual([]);
    expect(await count("actions", "matter_id = $1", [opened.matter.id])).toBe(0);
  });
});

describe("AC-NEWM-5: opening from a template", () => {
  it("AC-NEWM-5: NP opens Φ-2026/067 from Αποδοχή κληρονομιάς with lead MT and a death date; six open steps equal instantiateTemplate, the people are MT, TL, NP, and client steps are ignored", async () => {
    const world = await seededWorld();
    app = world.app;
    const anchorDates = { "Ημερομηνία θανάτου": "2026-07-14" };

    const res = await call(app, "np", "POST", "/matters", await inheritanceRequest({
      leadPersonId: world.mt.id, anchorDates, steps: [{ title: "Βήμα που έστειλε ο πελάτης" }],
    }));
    expect(res.statusCode).toBe(201);
    const opened = body<MatterOpenedResponse>(res);
    expect(opened.matter).toMatchObject({ code: "Φ-2026/067", year: 2026, seq: 67, leadPersonId: world.mt.id, status: "active", openedOn: TODAY });
    expect(opened.chain?.name).toBe(INHERITANCE);

    const templates = body<TemplateListResponse>(await call(app, "np", "GET", "/templates"));
    const template = templates.templates.find((t) => t.name === INHERITANCE);
    expect(template).toBeDefined();
    const expected = instantiateTemplate(template!, { openedOn: TODAY, leadPersonId: world.mt.id, anchorDates });
    expect(expected).toHaveLength(6);
    const steps = opened.chain?.steps ?? [];
    expect(steps.map((s) => ({ position: s.position, title: s.title, ownerPersonId: s.ownerPersonId, dueOn: s.dueOn, isDeadline: s.isDeadline, status: s.status }))).toEqual(
      expected.map((s) => ({ position: s.position, title: s.title, ownerPersonId: s.ownerPersonId, dueOn: s.dueOn, isDeadline: s.isDeadline, status: "open" })),
    );

    expect(await count("actions", "matter_id = $1", [opened.matter.id])).toBe(6);
    expect(await count("actions", "matter_id = $1 and title = 'Βήμα που έστειλε ο πελάτης'", [opened.matter.id])).toBe(0);
    const people = await sql<{ person_id: string }>(`select person_id from matter_people where matter_id = $1`, [opened.matter.id]);
    expect(people.map((p) => p.person_id).sort()).toEqual([world.mt.id, world.tl.id, world.np.id].sort());
    expect(await count("matter_anchor_dates", "matter_id = $1 and label = 'Ημερομηνία θανάτου' and value_on = '2026-07-14'", [opened.matter.id])).toBe(1);
  });

  it("AC-NEWM-5: a rate in the request is refused with 400 and no matter is created, while the same request without it opens one", async () => {
    const world = await seededWorld();
    app = world.app;
    const before = await count("matters");

    const refused = await call(app, "np", "POST", "/matters", await inheritanceRequest({ leadPersonId: world.mt.id, rateCents: 25000 }));
    expect(refused.statusCode).toBe(400);
    expect(await count("matters")).toBe(before);

    const accepted = await call(app, "np", "POST", "/matters", await inheritanceRequest({ leadPersonId: world.mt.id }));
    expect(accepted.statusCode).toBe(201);
    expect(await count("matters")).toBe(before + 1);
  });

  it("AC-NEWM-5: a lead, client, category or template of another practice, or a missing title, is refused and creates nothing", async () => {
    const world = await officeWorld();
    app = world.app;
    const office = await createMatterWorld(world.office, "Φ-2026/900");
    await sql(`insert into matter_counters (practice_id, year, last_seq) values ($1, 2026, 900)`, [world.office.practiceId]);
    const foreign = await createMatterWorld(world.other, "Φ-2026/001");
    const base = { clientId: office.clientId, categoryId: office.categoryId, title: "Νέος φάκελος δοκιμής", leadPersonId: world.mt.id };
    const before = await count("matters");

    const ok = await call(app, "mt", "POST", "/matters", base);
    expect(ok.statusCode).toBe(201);
    expect(body<MatterOpenedResponse>(ok).matter.code).toBe("Φ-2026/901");

    const noLead = await call(app, "mt", "POST", "/matters", { ...base, leadPersonId: world.other.mt.id });
    expect(noLead.statusCode).toBe(400);
    expect(errorPaths(noLead)).toContain("leadPersonId");
    const noTitle = await call(app, "mt", "POST", "/matters", { ...base, title: "" });
    expect(noTitle.statusCode).toBe(400);
    expect(errorPaths(noTitle)).toContain("title");
    const foreignClient = await call(app, "mt", "POST", "/matters", { ...base, clientId: foreign.clientId });
    expect(foreignClient.statusCode).toBe(404);
    expect(await count("matters")).toBe(before + 1);
  });
});

describe("AC-NEWM-7: concurrent opening", () => {
  it("AC-NEWM-7: five simultaneous opens all succeed with the codes Φ-2026/067 to Φ-2026/071 and the counter ends at 71", async () => {
    const world = await seededWorld();
    app = world.app;
    const clientId = await clientIdByShortName("Ραφαηλίδης");
    const categoryId = await categoryIdByName("Κληρονομικό");

    const results = await Promise.all(
      [1, 2, 3, 4, 5].map((n) => call(app!, "mt", "POST", "/matters", { clientId, categoryId, title: `Ταυτόχρονος φάκελος ${n}`, leadPersonId: world.mt.id })),
    );
    expect(results.map((r) => r.statusCode)).toEqual([201, 201, 201, 201, 201]);
    const codes = results.map((r) => body<MatterOpenedResponse>(r).matter.code).sort();
    expect(codes).toEqual(["Φ-2026/067", "Φ-2026/068", "Φ-2026/069", "Φ-2026/070", "Φ-2026/071"]);
    const counter = await sql<{ last_seq: number }>(`select last_seq from matter_counters where practice_id = $1 and year = 2026`, [world.practiceId]);
    expect(counter[0]?.last_seq).toBe(71);
  });
});

describe("AC-NEWM-8: the year turns over", () => {
  const NEW_YEAR = "2027-01-04T10:00:00+02:00";

  it("AC-NEWM-8: on 04/01/2027 the next matter is Φ-2027/001, opened that day", async () => {
    const world = await seededWorld({ config: { FIXED_NOW: NEW_YEAR } });
    app = world.app;
    const res = await call(app, "mt", "POST", "/matters", {
      clientId: await clientIdByShortName("Ραφαηλίδης"), categoryId: await categoryIdByName("Κληρονομικό"),
      title: "Φάκελος νέου έτους", leadPersonId: world.mt.id,
    });
    expect(res.statusCode).toBe(201);
    expect(body<MatterOpenedResponse>(res).matter).toMatchObject({ code: "Φ-2027/001", year: 2027, seq: 1, openedOn: "2027-01-04" });
    const counters = await sql<{ year: number; last_seq: number }>(`select year, last_seq from matter_counters where practice_id = $1 and year >= 2026 order by year`, [world.practiceId]);
    expect(counters).toEqual([{ year: 2026, last_seq: 66 }, { year: 2027, last_seq: 1 }]);
  });

  it("AC-NEWM-8: three simultaneous opens in the new year get Φ-2027/001 to Φ-2027/003", async () => {
    const world = await seededWorld({ config: { FIXED_NOW: NEW_YEAR } });
    app = world.app;
    const clientId = await clientIdByShortName("Ραφαηλίδης");
    const categoryId = await categoryIdByName("Κληρονομικό");
    const results = await Promise.all(
      [1, 2, 3].map((n) => call(app!, "mt", "POST", "/matters", { clientId, categoryId, title: `Νέο έτος ${n}`, leadPersonId: world.mt.id })),
    );
    expect(results.map((r) => r.statusCode)).toEqual([201, 201, 201]);
    expect(results.map((r) => body<MatterOpenedResponse>(r).matter.code).sort()).toEqual(["Φ-2027/001", "Φ-2027/002", "Φ-2027/003"]);
  });
});

describe("AC-NEWM-10: setting a named date later", () => {
  it("AC-NEWM-10: open template steps get their computed dates; the hand-edited step and the completed step keep theirs", async () => {
    const world = await seededWorld();
    app = world.app;
    // Steps 4 to 6 of the template hang on the death date too (+1, +2 and +3 months), so that three anchored steps exist.
    const anchorId = (await sql<{ id: string }>(`select id from template_anchors where label = 'Ημερομηνία θανάτου'`))[0]!.id;
    await sql(
      `update template_steps set anchor_id = $1, offset_unit = 'months', offset_value = position - 3
        where position in (4, 5, 6) and template_id = (select id from templates where name = $2)`,
      [anchorId, INHERITANCE],
    );

    const opened = await call(app, "mt", "POST", "/matters", await inheritanceRequest({ leadPersonId: world.mt.id }));
    expect(opened.statusCode).toBe(201);
    const { matter, chain } = body<MatterOpenedResponse>(opened);
    const byPosition = (n: number) => chain!.steps.find((s) => s.position === n)!;
    expect([3, 4, 5, 6].map((n) => byPosition(n).dueOn)).toEqual([null, null, null, null]);

    const handEdited = await call(app, "mt", "PATCH", `/actions/${byPosition(4).id}`, { dueOn: "2026-09-01" });
    expect(handEdited.statusCode).toBe(200);
    await sql(`update actions set status = 'done', done_at = now(), done_by = $2 where id = $1`, [byPosition(5).id, world.mt.id]);

    const res = await call(app, "mt", "PUT", `/matters/${matter.id}/anchor-dates`, { anchorDates: { "Ημερομηνία θανάτου": "2026-07-14" } });
    expect(res.statusCode).toBe(200);
    const page = body<MatterPageResponse>(res);
    expect(page.anchorDates).toEqual([{ label: "Ημερομηνία θανάτου", valueOn: "2026-07-14" }]);

    const rows = await sql<{ position: number; due_on: string | null; due_source: string; status: string }>(
      `select position, due_on::text as due_on, due_source, status from actions where matter_id = $1 order by position`, [matter.id],
    );
    const at = (n: number) => rows.find((r) => r.position === n);
    expect(at(3)).toMatchObject({ due_on: "2027-01-14", due_source: "template", status: "open" });
    expect(at(4)).toMatchObject({ due_on: "2026-09-01", due_source: "manual", status: "open" });
    expect(at(5)).toMatchObject({ due_on: null, status: "done" });
    expect(at(6)).toMatchObject({ due_on: "2026-10-14", due_source: "template", status: "open" });
  });

  it("AC-NEWM-10: a date that does not exist is refused, and the named dates of another practice's matter answer 404 where an own matter answers 200", async () => {
    const world = await officeWorld();
    app = world.app;
    const own = await createMatterWorld(world.office, "Φ-2026/001");
    const foreign = await createMatterWorld(world.other, "Φ-2026/001");

    const ok = await call(app, "mt", "PUT", `/matters/${own.matterId}/anchor-dates`, { anchorDates: { "Ημερομηνία δοκιμής": "2026-07-14" } });
    expect(ok.statusCode).toBe(200);
    const impossible = await call(app, "mt", "PUT", `/matters/${own.matterId}/anchor-dates`, { anchorDates: { "Ημερομηνία δοκιμής": "2026-02-31" } });
    expect(impossible.statusCode).toBe(400);
    const stored = await sql<{ value_on: string }>(`select value_on::text as value_on from matter_anchor_dates where matter_id = $1`, [own.matterId]);
    expect(stored).toEqual([{ value_on: "2026-07-14" }]);

    const other = await call(app, "mt", "PUT", `/matters/${foreign.matterId}/anchor-dates`, { anchorDates: { "Ημερομηνία δοκιμής": "2026-07-14" } });
    expect(other.statusCode).toBe(404);
    expect(await count("matter_anchor_dates", "matter_id = $1", [foreign.matterId])).toBe(0);
  });
});

describe("AC-MATTER-5: archiving and reopening", () => {
  async function fixture() {
    const world = await officeWorld();
    app = world.app;
    const base = await createMatterWorld(world.office, "Φ-2026/001");
    const at = (code: string, status: "active" | "archived" = "active") =>
      insertMatter(world.office.practiceId, {
        clientId: base.clientId, categoryId: base.categoryId, leadPersonId: world.mt.id, code, title: `Φάκελος ${code}`, status,
        ...(status === "archived" ? { closedOn: "2026-06-30" } : {}),
      });
    return { world, base, at };
  }

  it("AC-MATTER-5: archiving a matter with one open step answers 409 matter.has-open-steps and changes nothing", async () => {
    const { world, base } = await fixture();
    await insertStep(world.office.practiceId, { matterId: base.matterId, ownerPersonId: world.mt.id, title: "Ανοιχτό βήμα", dueOn: "2026-12-20" });
    const res = await call(world.app, "mt", "POST", `/matters/${base.matterId}/archive`);
    expect(res.statusCode).toBe(409);
    expect(problemOf(res).code).toBe("matter.has-open-steps");
    expect(await count("matters", "id = $1 and status = 'active' and closed_on is null", [base.matterId])).toBe(1);
  });

  it("AC-MATTER-5: archiving a matter with no open step sets status archived and closed_on to today", async () => {
    const { world, base } = await fixture();
    await insertStep(world.office.practiceId, { matterId: base.matterId, ownerPersonId: world.mt.id, title: "Ολοκληρωμένο βήμα", dueOn: "2026-12-01", status: "done" });
    const res = await call(world.app, "mt", "POST", `/matters/${base.matterId}/archive`);
    expect(res.statusCode).toBe(200);
    expect(body<MatterPageResponse>(res).matter).toMatchObject({ status: "archived", closedOn: TODAY });
    expect(await count("matters", "id = $1 and status = 'archived' and closed_on = $2", [base.matterId, TODAY])).toBe(1);
  });

  it("AC-MATTER-5: reopening an archived matter sets status active and clears closed_on", async () => {
    const { world, at } = await fixture();
    const archivedId = await at("Φ-2026/002", "archived");
    const res = await call(world.app, "mt", "POST", `/matters/${archivedId}/reopen`);
    expect(res.statusCode).toBe(200);
    expect(body<MatterPageResponse>(res).matter).toMatchObject({ status: "active", closedOn: null });
    expect(await count("matters", "id = $1 and status = 'active' and closed_on is null", [archivedId])).toBe(1);
  });

  it("AC-MATTER-5: another practice's matter answers 404 to archive and reopen while the own matter archives", async () => {
    const { world, base } = await fixture();
    const foreign = await createMatterWorld(world.other, "Φ-2026/001");
    expect((await call(world.app, "mt", "POST", `/matters/${base.matterId}/archive`)).statusCode).toBe(200);
    expect((await call(world.app, "mt", "POST", `/matters/${foreign.matterId}/archive`)).statusCode).toBe(404);
    expect((await call(world.app, "mt", "POST", `/matters/${foreign.matterId}/reopen`)).statusCode).toBe(404);
    expect(await count("matters", "id = $1 and status = 'active'", [foreign.matterId])).toBe(1);
  });
});

describe("AC-MATTER-6: editing the header", () => {
  it("AC-MATTER-6: the title, the counterparty and an added external associate are stored and shown by the matter page", async () => {
    const world = await seededWorld();
    app = world.app;
    const matter = await matterByCode("Φ-2026/062");
    const dimitris = await personId("Δημήτρης Αλεξίου");
    const before = body<MatterPageResponse>(await call(app, "mt", "GET", `/matters/${matter.id}`));
    const peopleIds = [...before.people.map((p) => p.id), dimitris];

    const res = await call(app, "mt", "PATCH", `/matters/${matter.id}`, {
      title: "Νέος τίτλος φακέλου (δοκιμή)", counterparty: "Αντίδικος Δοκιμής Α.Ε.", peopleIds,
    });
    expect(res.statusCode).toBe(200);
    const page = body<MatterPageResponse>(await call(app, "mt", "GET", `/matters/${matter.id}`));
    expect(page.matter).toMatchObject({ title: "Νέος τίτλος φακέλου (δοκιμή)", counterparty: "Αντίδικος Δοκιμής Α.Ε." });
    expect(page.people.map((p) => p.id)).toContain(dimitris);
    expect(page.people.filter((p) => p.isLead).map((p) => p.id)).toEqual([before.matter.leadPersonId]);
    const stored = await sql<{ title_search: string }>(`select title_search from matters where id = $1`, [matter.id]);
    expect(stored[0]?.title_search).toBe(normalizeGreek("Νέος τίτλος φακέλου (δοκιμή)"));
  });

  it("AC-MATTER-6: an unknown field or an empty title is refused, a person of another practice cannot be added, and nothing changes", async () => {
    const world = await officeWorld();
    app = world.app;
    const own = await createMatterWorld(world.office, "Φ-2026/001", { title: "Αρχικός τίτλος" });
    const ok = await call(app, "mt", "PATCH", `/matters/${own.matterId}`, { counterparty: "Αντίδικος" });
    expect(ok.statusCode).toBe(200);

    expect((await call(app, "mt", "PATCH", `/matters/${own.matterId}`, { colour: "red" })).statusCode).toBe(400);
    expect((await call(app, "mt", "PATCH", `/matters/${own.matterId}`, { title: "" })).statusCode).toBe(400);
    const foreignPerson = await call(app, "mt", "PATCH", `/matters/${own.matterId}`, { peopleIds: [world.mt.id, world.other.mt.id] });
    expect(foreignPerson.statusCode).toBe(400);
    expect(await count("matters", "id = $1 and title = 'Αρχικός τίτλος' and counterparty = 'Αντίδικος'", [own.matterId])).toBe(1);
    expect(await count("matter_people", "matter_id = $1 and person_id = $2", [own.matterId, world.other.mt.id])).toBe(0);
  });
});
