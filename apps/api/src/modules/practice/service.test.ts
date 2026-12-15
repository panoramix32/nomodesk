import { PracticeSummaryResponse } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import { toPracticeSummary } from "./service.js";

const row = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "Γραφείο δοκιμής",
  timezone: "Europe/Athens",
  categories: 2,
  templates: 1,
  matters: 5,
  activeMatters: 3,
  archivedMatters: 2,
  clients: 4,
  categoryNames: ["Ενοχικό", "Εμπράγματο"],
  templateNames: ["Αποδοχή κληρονομιάς"],
};

describe("practice summary", () => {
  it("shapes the counts, the matter split and the names into a valid answer", () => {
    const summary = PracticeSummaryResponse.parse(toPracticeSummary(row));
    expect(summary.practice).toEqual({ id: row.id, name: row.name, timezone: "Europe/Athens" });
    expect(summary.counts).toEqual({ categories: 2, templates: 1, matters: 5, clients: 4, activeMatters: 3, archivedMatters: 2 });
    expect(summary.categoryNames).toEqual(["Ενοχικό", "Εμπράγματο"]);
    expect(summary.templateNames).toEqual(["Αποδοχή κληρονομιάς"]);
  });

  it("answers empty name lists and zero counts for an empty practice", () => {
    const empty = { ...row, categories: 0, templates: 0, matters: 0, activeMatters: 0, archivedMatters: 0, clients: 0, categoryNames: [], templateNames: [] };
    expect(PracticeSummaryResponse.parse(toPracticeSummary(empty))).toMatchObject({ categoryNames: [], templateNames: [], counts: { matters: 0 } });
  });

  it("copies the name lists, so the answer does not share arrays with the row", () => {
    const summary = toPracticeSummary(row);
    expect(summary.categoryNames).not.toBe(row.categoryNames);
    expect(summary.templateNames).not.toBe(row.templateNames);
  });
});
