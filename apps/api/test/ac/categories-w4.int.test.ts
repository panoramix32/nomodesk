// Wave 4 acceptance test of the matter count of a category (SPEC §5.5, §7): every category of GET /categories carries
// matterCount, the matters of the practice in it, active and archived together; POST /categories answers 0; opening a matter
// raises the count by one; and reading the list writes no audit row (a count changes nothing in what is recorded).
import { afterEach, describe, expect, it } from "vitest";
import type { Category } from "@nomodesk/shared";
import type { TestApp } from "../helpers/index.js";
import { sql } from "../helpers/ac/office.js";
import { body, call, categoryIdByName, clientIdByShortName, seededWorld } from "../helpers/ac/wave2.js";

let app: TestApp | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

type Counted = Category & { matterCount?: unknown };

describe("AC-ADMIN-19: matters per category", () => {
  it("AC-ADMIN-19: every category carries matterCount equal to its matters, active and archived, the first list adds up to 18, a created category has 0, Κληρονομικό counts 1 more after a matter is opened, and the 2 reads add 0 audit rows", async () => {
    const w = await seededWorld();
    app = w.app;
    const audit = w.app.recordedAudit;
    expect(audit, "the test app records audit rows in memory").not.toBeNull();

    const expected = new Map(
      (await sql<{ id: string; n: string }>(`select category_id as id, count(*)::text as n from matters group by category_id`)).map((row) => [row.id, Number(row.n)]),
    );
    expect([...expected.values()].reduce((sum, n) => sum + n, 0), "the seed holds 18 matters").toBe(18);

    const rowsBefore = audit?.entries.length ?? 0;
    const first = await call(w.app, "mt", "GET", "/categories");
    expect(first.statusCode).toBe(200);
    expect(audit?.entries.length, "the first read adds 0 audit rows").toBe(rowsBefore);
    const list = body<{ categories: Counted[] }>(first).categories;
    expect(list, "13 categories").toHaveLength(13);
    for (const category of list) {
      expect(category.matterCount, `${category.name} carries matterCount`).toBe(expected.get(category.id) ?? 0);
    }
    expect(list.reduce((sum, category) => sum + Number(category.matterCount ?? 0), 0), "the counts add up to 18").toBe(18);

    const created = await call(w.app, "mt", "POST", "/categories", { name: "Ναυτικό", groupName: "Εμπορικό" });
    expect(created.statusCode).toBe(201);
    expect(body<Counted>(created).matterCount, "a created category counts 0").toBe(0);

    const inheritance = list.find((category) => category.name === "Κληρονομικό");
    expect(inheritance, "the category Κληρονομικό").toBeDefined();
    const opened = await call(w.app, "mt", "POST", "/matters", {
      clientId: await clientIdByShortName("Ραφαηλίδης"),
      categoryId: await categoryIdByName("Κληρονομικό"),
      title: "Φάκελος που αυξάνει το πλήθος (δοκιμή)",
      leadPersonId: w.mt.id,
    });
    expect(opened.statusCode, "a matter is opened in Κληρονομικό").toBe(201);

    const rowsBeforeSecond = audit?.entries.length ?? 0;
    const second = await call(w.app, "mt", "GET", "/categories");
    expect(second.statusCode).toBe(200);
    expect(audit?.entries.length, "the second read adds 0 audit rows").toBe(rowsBeforeSecond);
    const after = body<{ categories: Counted[] }>(second).categories;
    expect(after.find((category) => category.name === "Κληρονομικό")?.matterCount, "Κληρονομικό counts 1 more").toBe(Number(inheritance?.matterCount) + 1);
    expect(after.find((category) => category.name === "Ναυτικό")?.matterCount, "the created category still counts 0").toBe(0);
  });
});
