// Integration tests of the category and template administration on the worker schema: replacing or archiving a
// template leaves the matters opened from it as they were, the review mark follows the steps, a named owner must be an
// active person of the practice, names are unique, archiving is idempotent, and everything of another practice is not
// found. Self-contained (src/ cannot import test/): its own pool on DATABASE_URL.
import { PROBLEM_CODES } from "@nomodesk/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import pg from "pg";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AuditEntry, AuditRecorder } from "../../lib/audit.js";
import { createClock } from "../../lib/clock.js";
import type { AuthContext } from "../../lib/types.js";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
afterAll(async () => {
  await pool.end();
});

async function q<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  const { rows } = await pool.query(text, params);
  return rows as T[];
}
async function one(text: string, params: unknown[] = []): Promise<string> {
  return ((await q<{ id: string }>(text, params))[0] as { id: string }).id;
}

class Recorder implements AuditRecorder {
  entries: AuditEntry[] = [];
  async record(_db: unknown, entry: AuditEntry): Promise<void> {
    this.entries.push(structuredClone(entry));
  }
}

interface World {
  practiceId: string;
  mt: string;
  np: string;
  category: string;
  archivedCategory: string;
  otherPracticeId: string;
  otherCategory: string;
  otherPerson: string;
}

async function office(name: string) {
  const practiceId = await one(`insert into practices (name) values ($1) returning id`, [name]);
  const category = await one(
    `insert into categories (practice_id, name, group_name, sort_order) values ($1, 'Ενοχικό', 'Αστικό', 1) returning id`,
    [practiceId],
  );
  const person = (full: string, initials: string, admin: boolean) =>
    one(
      `insert into people (practice_id, kind, full_name, initials, is_admin) values ($1, 'user', $2, $3, $4) returning id`,
      [practiceId, full, initials, admin],
    );
  return {
    practiceId,
    category,
    mt: await person("Μαρία Θεοδωρίδου", "ΜΘ", true),
    np: await person("Νίκος Παπαδάκης", "ΝΠ", false),
  };
}

async function buildWorld(): Promise<World> {
  await q(`truncate table practices restart identity cascade`);
  const a = await office("Γραφείο Α");
  const b = await office("Γραφείο Β");
  const archivedCategory = await one(
    `insert into categories (practice_id, name, group_name, sort_order, archived) values ($1, 'Παλαιό', 'Αστικό', 2, true) returning id`,
    [a.practiceId],
  );
  return {
    practiceId: a.practiceId,
    mt: a.mt,
    np: a.np,
    category: a.category,
    archivedCategory,
    otherPracticeId: b.practiceId,
    otherCategory: b.category,
    otherPerson: b.mt,
  };
}

let app: FastifyInstance | null = null;
let world: World;
let audit: Recorder;

async function start(): Promise<FastifyInstance> {
  audit = new Recorder();
  const callers: Record<string, AuthContext> = {
    mt: { personId: world.mt, practiceId: world.practiceId, isAdmin: true, authUserId: "auth-mt" },
    np: { personId: world.np, practiceId: world.practiceId, isAdmin: false, authUserId: "auth-np" },
    other: { personId: world.otherPerson, practiceId: world.otherPracticeId, isAdmin: true, authUserId: "auth-other" },
  };
  app = await buildApp({
    audit,
    clock: createClock("2026-12-14T09:00:00+02:00"),
    sessionResolver: async (request: FastifyRequest) => {
      const name = request.headers["x-test-person"];
      return typeof name === "string" ? (callers[name] ?? null) : null;
    },
  });
  return app;
}

const send = (
  a: FastifyInstance,
  who: string,
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  url: string,
  payload?: object,
) => a.inject({ method, url, headers: { "x-test-person": who }, ...(payload ? { payload } : {}) });

const step = (title: string, extra: Record<string, unknown> = {}) => ({
  title,
  howNote: null,
  anchorLabel: null,
  offsetValue: 3,
  offsetUnit: "days",
  ownerMode: "lead",
  isDeadline: false,
  ...extra,
});

interface TemplateBody {
  id: string;
  reviewedAt: string | null;
  reviewedBy: string | null;
  archived: boolean;
  sortOrder: number;
  anchors: { label: string }[];
  steps: {
    title: string;
    position: number;
    anchorLabel: string | null;
    ownerPersonId: string | null;
    isDeadline: boolean;
  }[];
}

async function createTemplate(a: FastifyInstance, name = "Αγωγή") {
  const res = await send(a, "mt", "POST", "/templates", {
    categoryId: world.category,
    name,
    anchors: [{ label: "Ημερομηνία επίδοσης" }],
    steps: [
      step("Σύνταξη"),
      step("Κατάθεση", { anchorLabel: "Ημερομηνία επίδοσης", isDeadline: true, howNote: "Πρώτα\nμετά" }),
    ],
  });
  expect(res.statusCode).toBe(201);
  return res.json() as TemplateBody;
}

/** A matter opened from the template, with its chain and steps copied as the matters module leaves them. */
async function matterFrom(templateId: string) {
  const client = await one(
    `insert into clients (practice_id, name, type, name_search, created_by) values ($1, 'Πελάτης ΑΕ', 'legal', 'πελατης αε', $2) returning id`,
    [world.practiceId, world.mt],
  );
  const matter = await one(
    `insert into matters (practice_id, client_id, code, year, seq, category_id, template_id, title, title_search, status, lead_person_id, opened_on, created_by)
     values ($1, $2, 'Φ-2026/001', 2026, 1, $3, $4, 'Φάκελος', 'φακελος', 'active', $5, '2026-12-01', $5) returning id`,
    [world.practiceId, client, world.category, templateId, world.mt],
  );
  const chain = await one(
    `insert into chains (practice_id, matter_id, name, template_id) values ($1, $2, 'Αγωγή', $3) returning id`,
    [world.practiceId, matter, templateId],
  );
  for (const [i, title] of ["Σύνταξη", "Κατάθεση"].entries()) {
    await q(
      `insert into actions (practice_id, matter_id, chain_id, position, title, owner_person_id, due_on, created_by)
       values ($1, $2, $3, $4, $5, $6, '2026-12-04', $6)`,
      [world.practiceId, matter, chain, i + 1, title, world.mt],
    );
  }
  await q(
    `insert into matter_anchor_dates (practice_id, matter_id, label, value_on) values ($1, $2, 'Ημερομηνία επίδοσης', '2026-12-02')`,
    [world.practiceId, matter],
  );
  return matter;
}

const matterDigest = async (matterId: string) => ({
  matter: await q(`select * from matters where id = $1`, [matterId]),
  chains: await q(`select * from chains where matter_id = $1 order by id`, [matterId]),
  actions: await q(`select * from actions where matter_id = $1 order by id`, [matterId]),
  anchors: await q(`select * from matter_anchor_dates where matter_id = $1 order by id`, [matterId]),
});

beforeEach(async () => {
  world = await buildWorld();
});
afterEach(async () => {
  await app?.close();
  app = null;
});

describe("templates and the matters opened from them", () => {
  it("replacing the steps and named dates, then archiving the template, leaves the matter exactly as it was", async () => {
    const a = await start();
    const template = await createTemplate(a);
    expect(template.steps.map((s) => [s.position, s.title, s.anchorLabel, s.isDeadline])).toEqual([
      [1, "Σύνταξη", null, false],
      [2, "Κατάθεση", "Ημερομηνία επίδοσης", true],
    ]);
    const matter = await matterFrom(template.id);
    const before = await matterDigest(matter);

    const replaced = await send(a, "mt", "PUT", `/templates/${template.id}`, {
      categoryId: world.category,
      name: "Αγωγή",
      anchors: [],
      steps: [step("Νέο μοναδικό βήμα", { offsetValue: 1, offsetUnit: "months" })],
    });
    expect(replaced.statusCode).toBe(200);
    expect((replaced.json() as TemplateBody).steps.map((s) => s.title)).toEqual(["Νέο μοναδικό βήμα"]);
    expect(await q(`select count(*)::int as n from template_anchors where template_id = $1`, [template.id])).toEqual([
      { n: 0 },
    ]);
    expect((await send(a, "mt", "DELETE", `/templates/${template.id}`)).statusCode).toBe(204);
    expect(await matterDigest(matter), "the matter, its chain, steps and named dates").toEqual(before);
  });

  it("keeps the review mark for a rename and clears it for a change of the steps", async () => {
    const a = await start();
    const template = await createTemplate(a);
    const reviewed = await send(a, "mt", "POST", `/templates/${template.id}/review`);
    expect(reviewed.json()).toMatchObject({ reviewedBy: world.mt });
    const body = {
      categoryId: world.category,
      anchors: [{ label: "Ημερομηνία επίδοσης" }],
      steps: [
        step("Σύνταξη"),
        step("Κατάθεση", { anchorLabel: "Ημερομηνία επίδοσης", isDeadline: true, howNote: "Πρώτα\nμετά" }),
      ],
    };
    const renamed = await send(a, "mt", "PUT", `/templates/${template.id}`, { ...body, name: "Αγωγή αποζημίωσης" });
    expect(renamed.json()).toMatchObject({ reviewedBy: world.mt });
    expect(audit.entries.at(-1)).toMatchObject({
      action: "update",
      entityType: "template",
      meta: { fields: ["name"] },
    });
    const unchanged = audit.entries.length;
    expect(
      (await send(a, "mt", "PUT", `/templates/${template.id}`, { ...body, name: "Αγωγή αποζημίωσης" })).statusCode,
    ).toBe(200);
    expect(audit.entries, "a save that changes nothing writes no row").toHaveLength(unchanged);
    const edited = await send(a, "mt", "PUT", `/templates/${template.id}`, {
      ...body,
      name: "Αγωγή αποζημίωσης",
      steps: [body.steps[1], body.steps[0]],
    });
    expect(edited.json()).toMatchObject({ reviewedAt: null, reviewedBy: null });
  });

  it("validates owners, names and archived categories, and refuses edits of an archived template", async () => {
    const a = await start();
    const owned = (ownerPersonId: string) =>
      send(a, "mt", "POST", "/templates", {
        categoryId: world.category,
        name: `Με υπεύθυνο ${ownerPersonId.slice(-4)}`,
        anchors: [],
        steps: [step("Βήμα", { ownerMode: "person", ownerPersonId })],
      });
    const foreign = await owned(world.otherPerson);
    expect(foreign.statusCode).toBe(400);
    expect(foreign.json()).toMatchObject({
      code: "validation.failed",
      errors: [{ path: "steps.0.ownerPersonId", code: PROBLEM_CODES.personUnknown }],
    });
    const ok = await owned(world.np);
    expect(ok.statusCode).toBe(201);
    expect((ok.json() as TemplateBody).steps[0]?.ownerPersonId).toBe(world.np);

    const missingOwner = await send(a, "mt", "POST", "/templates", {
      categoryId: world.category,
      name: "Χωρίς",
      steps: [step("Βήμα", { ownerMode: "person" })],
    });
    expect(missingOwner.statusCode).toBe(400);

    await createTemplate(a, "Διπλό");
    const duplicate = await send(a, "mt", "POST", "/templates", {
      categoryId: world.category,
      name: "Διπλό",
      steps: [step("Βήμα")],
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toMatchObject({ errors: [{ path: "name" }] });

    const archivedCategory = await send(a, "mt", "POST", "/templates", {
      categoryId: world.archivedCategory,
      name: "Νέο",
      steps: [step("Βήμα")],
    });
    expect(archivedCategory.json()).toMatchObject({
      code: "validation.failed",
      errors: [{ path: "categoryId", code: PROBLEM_CODES.categoryArchived }],
    });
    expect(
      (
        await send(a, "mt", "POST", "/templates", {
          categoryId: world.otherCategory,
          name: "Νέο",
          steps: [step("Βήμα")],
        })
      ).statusCode,
    ).toBe(404);

    const template = await createTemplate(a, "Προς αρχειοθέτηση");
    expect((await send(a, "mt", "DELETE", `/templates/${template.id}`)).statusCode).toBe(204);
    const rows = audit.entries.length;
    expect((await send(a, "mt", "DELETE", `/templates/${template.id}`)).statusCode).toBe(204);
    expect(audit.entries, "archiving twice writes one row").toHaveLength(rows);
    expect((await send(a, "mt", "POST", `/templates/${template.id}/review`)).json()).toMatchObject({
      code: PROBLEM_CODES.templateArchived,
    });
    const list = (await send(a, "np", "GET", "/templates")).json() as { templates: { id: string }[] };
    expect(list.templates.map((t) => t.id)).not.toContain(template.id);
  });
});

describe("categories", () => {
  it("refuses a name that differs only by case or accents, archives with an archive row, and keeps practices apart", async () => {
    const a = await start();
    const duplicate = await send(a, "mt", "POST", "/categories", { name: "ΕΝΟΧΙΚΟ", groupName: "Αστικό" });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toMatchObject({ code: "category.duplicate-name" });
    const created = await send(a, "mt", "POST", "/categories", { name: "Ναυτικό", groupName: "Εμπορικό" });
    expect(created.json()).toMatchObject({ sortOrder: 3, archived: false });
    expect((await send(a, "mt", "PATCH", `/categories/${world.category}`, { archived: true })).statusCode).toBe(200);
    expect(audit.entries.at(-1)).toMatchObject({
      action: "archive",
      entityType: "category",
      entityId: world.category,
      meta: { fields: ["archived"] },
    });
    expect((await send(a, "other", "PATCH", `/categories/${world.category}`, { name: "Ξένο" })).statusCode).toBe(404);
    expect((await send(a, "np", "POST", "/categories", { name: "Χ", groupName: "Υ" })).statusCode).toBe(403);
    const rename = await send(a, "mt", "PATCH", `/categories/${world.category}`, { name: "Παλαιό" });
    expect(rename.statusCode, "the name of an archived category is taken too").toBe(409);
  });
});
