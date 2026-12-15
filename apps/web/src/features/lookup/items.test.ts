import type { LookupResponse } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import { buildItems, hasNoResult, newClientHref, stepIndex } from "./items";

const client = { id: "c1", name: "Name", shortName: null, city: null, activeMatterCount: 1, archivedMatterCount: 0 };
const matter = {
  id: "m1",
  code: "F-2026/001",
  title: "Title",
  status: "active" as const,
  clientId: "c1",
  clientName: "Name",
  clientShortName: null,
  categoryName: "Cat",
  openedOn: "2026-01-02",
  nextStep: null,
};

function answer(mode: "search" | "recent", clients: LookupResponse["clients"], matters: LookupResponse["matters"]): LookupResponse {
  return { businessDate: "2026-12-15", mode, clients, matters };
}

describe("the rows of the palette", () => {
  it("lists clients, then matters, then the two new rows, with the target of each", () => {
    const items = buildItems(answer("search", [client], [matter]), "q");
    expect(items.map((item) => [item.kind, item.section, item.href])).toEqual([
      ["client", "clients", "/clients/c1"],
      ["matter", "matters", "/matters/m1"],
      ["newClient", "new", "/clients/new?name=q"],
      ["newMatter", "new", "/matters/new"],
    ]);
  });

  it("names the sections of the recent mode apart from those of a search", () => {
    const items = buildItems(answer("recent", [client], [matter]), "");
    expect(items.map((item) => item.section)).toEqual(["recentClients", "recentMatters", "new", "new"]);
    expect(items.find((item) => item.kind === "newClient")).toMatchObject({ href: "/clients/new", name: "" });
  });

  it("holds only the new rows before an answer and for an answer without a hit", () => {
    expect(hasNoResult(buildItems(undefined, "x"))).toBe(true);
    expect(hasNoResult(buildItems(answer("search", [], []), "x"))).toBe(true);
    expect(hasNoResult(buildItems(answer("search", [client], []), "x"))).toBe(false);
  });

  it("encodes the typed name in the address of the new client", () => {
    expect(newClientHref("A & B/é")).toBe("/clients/new?name=A%20%26%20B%2F%C3%A9");
    expect(newClientHref("")).toBe("/clients/new");
  });

  it("moves the active row around the list", () => {
    expect(stepIndex(0, -1, 5)).toBe(4);
    expect(stepIndex(4, 1, 5)).toBe(0);
    expect(stepIndex(2, 1, 5)).toBe(3);
    expect(stepIndex(0, 1, 0)).toBe(0);
  });
});
