import { MatterPageResponse, NOTE_EXCERPT_MAX, RegisterResponse } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import {
  buildMatterPage,
  buildRegister,
  compareEventsNewestFirst,
  compareMatterCodes,
  compareStepsEarliestFirst,
  registerLineCount,
  toEventSummary,
  type EventSummaryRow,
  type RegisterClientRow,
  type RegisterMatterRow,
  type StepRow,
  type StepSummaryRow,
} from "./service.js";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function eventRow(n: number, occurredOn: string, startTime: string | null, createdAt = "2026-12-14T08:00:00Z"): EventSummaryRow {
  return {
    id: id(n), matterId: id(900), matterCode: "Φ-2026/001", clientId: id(800), occurredOn, startTime,
    endTime: startTime ? "23:59" : null, minutes: 0, kind: "note", note: "σημείωση", billable: true, source: "composer",
    authorPersonId: id(700), authorName: "Α Β", authorInitials: "ΑΒ", createdAt: new Date(createdAt),
  };
}

function stepSummary(n: number, matterId: string, matterCode: string, dueOn: string | null): StepSummaryRow {
  return {
    id: id(n), matterId, matterCode, title: `Βήμα ${n}`, dueOn, isDeadline: false, anchorLabel: null,
    ownerPersonId: id(700), ownerName: "Α Β", ownerInitials: "ΑΒ",
  };
}

describe("orders", () => {
  it("orders entries newest first: date, timed before untimed, then creation", () => {
    const rows = [
      eventRow(1, "2026-12-13", "18:00"),
      eventRow(2, "2026-12-14", null, "2026-12-14T09:00:00Z"),
      eventRow(3, "2026-12-14", "10:00"),
      eventRow(4, "2026-12-14", null, "2026-12-14T10:00:00Z"),
      eventRow(5, "2026-12-14", "11:30"),
    ];
    expect(rows.sort(compareEventsNewestFirst).map((r) => r.id)).toEqual([id(5), id(3), id(4), id(2), id(1)]);
  });

  it("orders steps earliest first, undated last, ties by matter code", () => {
    const rows = [
      stepSummary(1, id(901), "Φ-2026/010", null),
      stepSummary(2, id(902), "Φ-2026/009", "2026-12-20"),
      stepSummary(3, id(903), "Φ-2026/002", "2026-12-20"),
      stepSummary(4, id(904), "Φ-2026/050", "2026-12-01"),
    ];
    expect(rows.sort(compareStepsEarliestFirst).map((r) => r.id)).toEqual([id(4), id(3), id(2), id(1)]);
  });

  it("orders matter codes by year then sequence, not as text", () => {
    const codes = [
      { year: 2026, seq: 100, code: "Φ-2026/100" },
      { year: 2025, seq: 900, code: "Φ-2025/900" },
      { year: 2026, seq: 9, code: "Φ-2026/009" },
    ];
    expect(codes.sort(compareMatterCodes).map((c) => c.code)).toEqual(["Φ-2025/900", "Φ-2026/009", "Φ-2026/100"]);
  });
});

describe("event summary", () => {
  it("cuts the note only when asked and maps a missing note to an empty text", () => {
    const row = { ...eventRow(1, "2026-12-14", "10:00"), note: "χ".repeat(NOTE_EXCERPT_MAX + 5) };
    const client = { name: "Πελάτης", shortName: null };
    expect(toEventSummary(row, client).note).toHaveLength(NOTE_EXCERPT_MAX + 5);
    expect(toEventSummary(row, client, { noteExcerpt: true }).note).toHaveLength(NOTE_EXCERPT_MAX);
    expect(toEventSummary({ ...row, note: null }, client).note).toBe("");
    expect(toEventSummary(row, client).createdAt).toBe("2026-12-14T08:00:00.000Z");
  });
});

describe("register", () => {
  const catA = { id: id(10), name: "Ενοχικό", groupName: "Αστικό", sortOrder: 2, archived: false };
  const catB = { id: id(11), name: "Εμπράγματο", groupName: "Αστικό", sortOrder: 1, archived: false };
  const catOld = { id: id(12), name: "Παλαιό", groupName: "Άλλο", sortOrder: 3, archived: true };
  const catUnused = { id: id(13), name: "Αχρησιμοποίητο", groupName: "Άλλο", sortOrder: 4, archived: true };
  const client = (n: number, name: string, active: number, archived: number): RegisterClientRow => ({
    id: id(n), name, shortName: null, type: "legal", city: null, nameSearch: name.toLowerCase(), activeCount: active, archivedCount: archived,
  });
  const clients = [client(20, "Άλφα", 2, 1), client(21, "Βήτα", 1, 0), client(22, "Γάμμα", 0, 3), client(23, "Δέλτα", 0, 0)];
  const matter = (n: number, seq: number, clientN: number, cat: typeof catA): RegisterMatterRow => ({
    id: id(n), code: `Φ-2026/${String(seq).padStart(3, "0")}`, year: 2026, seq, title: `Φάκελος ${seq}`, clientId: id(clientN),
    clientName: clients.find((c) => c.id === id(clientN))!.name, clientShortName: null, categoryId: cat.id, categoryName: cat.name,
    leadPersonId: id(700), openedOn: "2026-01-01",
  });
  const matters = [matter(30, 12, 20, catA), matter(31, 3, 20, catB), matter(32, 7, 21, catOld)];
  const input = {
    groupBy: "client" as const,
    categoryId: null,
    matters,
    clients,
    categories: [catB, catA, catOld, catUnused],
    lastEventOn: new Map([[id(30), "2026-12-10"]]),
    nextSteps: new Map([[id(31), stepSummary(40, id(31), "Φ-2026/003", "2026-12-15")]]),
  };

  it("groups by client in the given client order, lines by code, with the closing line of clients without active matters", () => {
    const body = RegisterResponse.parse(buildRegister(input));
    expect(body.groups.map((g) => [g.name, g.archivedCount, g.matters.map((m) => m.code)])).toEqual([
      ["Άλφα", 1, ["Φ-2026/003", "Φ-2026/012"]],
      ["Βήτα", 0, ["Φ-2026/007"]],
    ]);
    expect(body.groups[0]!.matters[0]!.nextStep?.title).toBe("Βήμα 40");
    expect(body.groups[0]!.matters[1]!.lastEventOn).toBe("2026-12-10");
    expect(body.groups[0]!.matters[0]!.lastEventOn).toBeNull();
    expect(body.clientsWithoutActiveMatter.map((c) => c.name)).toEqual(["Γάμμα", "Δέλτα"]);
    expect(body.totalActive).toBe(3);
    expect(registerLineCount(body)).toBe(3);
  });

  it("indexes non-archived categories and archived ones that still hold active matters, with unfiltered counts", () => {
    const body = buildRegister({ ...input, categoryId: catA.id });
    expect(body.categoryIndex.map((c) => [c.name, c.count])).toEqual([
      ["Εμπράγματο", 1],
      ["Ενοχικό", 1],
      ["Παλαιό", 1],
    ]);
    expect(body.groups.flatMap((g) => g.matters.map((m) => m.code))).toEqual(["Φ-2026/012"]);
    expect(body.totalActive).toBe(3);
    expect(body.clientsWithoutActiveMatter).toHaveLength(2);
  });

  it("groups by category in index order with the group name as subtitle", () => {
    const body = buildRegister({ ...input, groupBy: "category" });
    expect(body.groups.map((g) => [g.name, g.subtitle, g.archivedCount, g.matters.length])).toEqual([
      ["Εμπράγματο", "Αστικό", 0, 1],
      ["Ενοχικό", "Αστικό", 0, 1],
      ["Παλαιό", "Άλλο", 0, 1],
    ]);
  });

  it("returns empty groups and still the closing line when nothing is active", () => {
    const body = buildRegister({ ...input, matters: [], clients: clients.map((c) => ({ ...c, activeCount: 0 })) });
    expect(body.groups).toEqual([]);
    expect(body.clientsWithoutActiveMatter).toHaveLength(4);
    expect(body.totalActive).toBe(0);
  });
});

describe("matter page", () => {
  const matterId = id(900);
  const chainId = id(950);
  const step = (n: number, spec: Partial<StepRow>): StepRow => ({
    id: id(n), matterId, chainId: null, position: null, title: `Βήμα ${n}`, howNote: null, ownerPersonId: id(700),
    dueOn: null, isDeadline: false, dueSource: "manual", anchorLabel: null, offsetValue: null, offsetUnit: null,
    status: "open", doneAt: null, doneBy: null, createdAt: new Date("2026-10-01T08:00:00Z"),
    updatedAt: new Date("2026-10-01T08:00:00Z"), ...spec,
  });
  const header = {
    matter: {
      id: matterId, code: "Φ-2026/033", year: 2026, seq: 33, clientId: id(800), categoryId: id(10), templateId: null,
      title: "Αποδοχή", status: "active" as const, leadPersonId: id(702), counterparty: null, dropboxRef: null,
      rateCents: null, openedOn: "2026-10-01", closedOn: null, createdAt: new Date("2026-10-01T08:00:00Z"),
      updatedAt: new Date("2026-10-02T08:00:00Z"),
    },
    categoryName: "Κληρονομικό",
    templateName: null,
    client: { id: id(800), name: "Πελάτης", shortName: null, dropboxRef: null },
  };

  it("puts the lead first, then users, then external associates by name; chains by position; standalone open first", () => {
    const page = MatterPageResponse.parse(
      buildMatterPage({
        header,
        people: [
          { id: id(701), fullName: "Ωμέγα", initials: "Ω", kind: "user", active: true, roleTitle: null },
          { id: id(703), fullName: "Άλφα Εξωτερική", initials: "ΑΕ", kind: "external", active: true, roleTitle: "Συμβολαιογράφος" },
          { id: id(702), fullName: "Ζήτα", initials: "Ζ", kind: "user", active: true, roleTitle: null },
          { id: id(704), fullName: "Βήτα", initials: "Β", kind: "user", active: false, roleTitle: null },
        ],
        anchorDates: [{ label: "Ημερομηνία θανάτου", valueOn: null }],
        chains: [{ id: chainId, matterId, name: "Αλυσίδα", templateId: null, version: 3 }],
        steps: [
          step(1, { chainId, position: 3 }),
          step(2, { chainId, position: 1, status: "done", doneAt: new Date("2026-11-01T10:00:00Z") }),
          step(3, { chainId, position: 2 }),
          step(4, { status: "done", doneAt: new Date("2026-11-02T10:00:00Z") }),
          step(5, { dueOn: null }),
          step(6, { dueOn: "2026-12-01" }),
          step(7, { status: "done", doneAt: new Date("2026-11-05T10:00:00Z") }),
        ],
        time: { billableMinutes: 60, nonBillableMinutes: 0, billableAmountCents: 15000, eventCount: 2 },
      }),
    );
    expect(page.people.map((p) => [p.fullName, p.isLead])).toEqual([
      ["Ζήτα", true],
      ["Βήτα", false],
      ["Ωμέγα", false],
      ["Άλφα Εξωτερική", false],
    ]);
    expect(page.chains[0]!.steps.map((s) => s.position)).toEqual([1, 2, 3]);
    expect(page.chains[0]!.version).toBe(3);
    expect(page.standaloneSteps.map((s) => s.id)).toEqual([id(6), id(5), id(7), id(4)]);
    expect(page.matter).toMatchObject({ categoryName: "Κληρονομικό", templateName: null, updatedAt: "2026-10-02T08:00:00.000Z" });
    expect(page.time.billableAmountCents).toBe(15000);
  });
});
