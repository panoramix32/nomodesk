import { ClientCardResponse, ClientListResponse, NOTE_EXCERPT_MAX } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import type { EventSummaryRow, StepSummaryRow } from "../matters/service.js";
import { buildClientCard, buildClientList, type ClientFields, type ClientMatterRow } from "./service.js";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const client: ClientFields = {
  id: id(1), name: "ΒΟΡΤΥΠ Α.Ε.", shortName: "ΒΟΡΤΥΠ", type: "legal", taxId: "123456789", city: "Θεσσαλονίκη",
  contactName: "Επαφή", phone: "2310000000", email: "info@example.test", dropboxRef: "Πελάτες/ΒΟΡΤΥΠ", clientSince: 2019,
  createdAt: new Date("2026-01-05T08:00:00Z"), updatedAt: new Date("2026-01-06T08:00:00Z"),
};

const matter = (n: number, seq: number, status: "active" | "archived", openedOn: string, closedOn: string | null = null): ClientMatterRow => ({
  id: id(n), code: `Φ-2026/${String(seq).padStart(3, "0")}`, year: 2026, seq, title: `Φάκελος ${seq}`, status,
  categoryId: id(50), categoryName: "Ενοχικό", leadPersonId: id(60), leadName: "Μαρία Θεοδωρίδου", openedOn, closedOn,
});

const event = (n: number, matterId: string, occurredOn: string, note: string | null = "Σημείωση"): EventSummaryRow => ({
  id: id(n), matterId, matterCode: "Φ-2026/000", clientId: id(1), occurredOn, startTime: "10:00", endTime: "10:30",
  minutes: 30, kind: "call", note, billable: true, source: "composer", authorPersonId: id(60), authorName: "Μαρία",
  authorInitials: "Μ", createdAt: new Date("2026-12-14T08:00:00Z"),
});

const step = (n: number, matterId: string, dueOn: string): StepSummaryRow => ({
  id: id(n), matterId, matterCode: "Φ-2026/000", title: `Βήμα ${n}`, dueOn, isDeadline: false, anchorLabel: null,
  ownerPersonId: id(60), ownerName: "Μαρία", ownerInitials: "Μ", chainPosition: null, chainLength: null,
});
const DAY = "2026-12-14";

describe("client card", () => {
  it("orders active matters without due work by opening date and archived ones by closing date, newest first", () => {
    const card = ClientCardResponse.parse(
      buildClientCard({
        businessDate: DAY,
        client,
        matters: [
          matter(10, 41, "active", "2026-09-01"),
          matter(11, 88, "archived", "2024-01-01", "2024-07-10"),
          matter(12, 57, "active", "2026-11-01"),
          matter(13, 112, "archived", "2025-02-01", "2026-06-30"),
        ],
        lastEvents: [],
        nextSteps: [],
      }),
    );
    expect(card.activeMatters.map((m) => m.code)).toEqual(["Φ-2026/057", "Φ-2026/041"]);
    expect(card.archivedMatters.map((m) => m.code)).toEqual(["Φ-2026/112", "Φ-2026/088"]);
    expect(card.client).toMatchObject({ taxId: "123456789", createdAt: "2026-01-05T08:00:00.000Z" });
  });

  it("quotes the latest note as an excerpt and picks the client's latest entry and earliest next step", () => {
    const long = "λ".repeat(NOTE_EXCERPT_MAX * 2);
    const card = buildClientCard({
      businessDate: DAY,
      client,
      matters: [matter(10, 41, "active", "2026-09-01"), matter(12, 57, "active", "2026-11-01"), matter(13, 112, "archived", "2025-02-01", "2026-06-30")],
      lastEvents: [event(20, id(10), "2026-12-14", long), event(21, id(12), "2026-12-13"), event(22, id(13), "2026-06-29")],
      nextSteps: [step(30, id(12), "2026-12-14"), step(31, id(10), "2026-12-11"), step(32, id(13), "2026-01-01")],
    });
    const m041 = card.activeMatters.find((m) => m.id === id(10))!;
    expect(m041.lastEvent?.note).toHaveLength(NOTE_EXCERPT_MAX);
    expect(m041.lastEvent?.clientName).toBe("ΒΟΡΤΥΠ Α.Ε.");
    expect(m041.nextStep?.dueOn).toBe("2026-12-11");
    expect(card.lastEvent?.id).toBe(id(20));
    expect(card.lastEvent?.note).toHaveLength(NOTE_EXCERPT_MAX);
    expect(card.nextStep?.id).toBe(id(31));
    // An archived matter never shows a next step, even if one were returned for it.
    expect(card.archivedMatters[0]!.nextStep).toBeNull();
    expect(card.archivedMatters[0]!.lastEvent?.id).toBe(id(22));
  });

  it("is an empty card for a client without matters", () => {
    const card = buildClientCard({ businessDate: DAY, client, matters: [], lastEvents: [], nextSteps: [] });
    expect(card).toMatchObject({ businessDate: DAY, activeMatters: [], archivedMatters: [], lastEvent: null, nextStep: null });
  });

  it("puts overdue matters first (oldest due date first), then matters due today, then the rest by opening date", () => {
    const card = ClientCardResponse.parse(
      buildClientCard({
        businessDate: DAY,
        client,
        matters: [
          matter(10, 41, "active", "2026-12-01"),
          matter(11, 42, "active", "2026-01-01"),
          matter(12, 43, "active", "2026-11-01"),
          matter(13, 44, "active", "2026-10-01"),
          matter(14, 45, "active", "2026-09-01"),
          matter(15, 46, "active", "2026-09-01"),
        ],
        lastEvents: [],
        nextSteps: [
          step(30, id(11), "2026-12-12"),
          step(31, id(12), "2026-12-10"),
          step(32, id(13), "2026-12-14"),
          step(33, id(14), "2026-12-15"),
        ],
      }),
    );
    // 43 (overdue since 10/12), 42 (since 12/12), 44 (today), then 41, 46, 45 by opening date and code, newest first.
    expect(card.activeMatters.map((m) => m.code)).toEqual(["Φ-2026/043", "Φ-2026/042", "Φ-2026/044", "Φ-2026/041", "Φ-2026/046", "Φ-2026/045"]);
    expect(card.businessDate).toBe(DAY);
  });

  it("names the lead of every matter and carries the chain position and length of each next step", () => {
    const card = buildClientCard({
      businessDate: DAY,
      client,
      matters: [matter(10, 41, "active", "2026-09-01"), { ...matter(13, 112, "archived", "2025-02-01", "2026-06-30"), leadName: "Ανενεργός Συνεργάτης" }],
      lastEvents: [],
      nextSteps: [{ ...step(30, id(10), "2026-12-14"), chainPosition: 3, chainLength: 4 }],
    });
    expect(card.activeMatters[0]).toMatchObject({ leadName: "Μαρία Θεοδωρίδου", nextStep: { chainPosition: 3, chainLength: 4 } });
    expect(card.archivedMatters[0]!.leadName).toBe("Ανενεργός Συνεργάτης");
    expect(card.nextStep).toMatchObject({ chainPosition: 3, chainLength: 4 });
  });
});

describe("client list", () => {
  it("orders by name, Greek before Latin, ties by id, whatever order the rows come in", () => {
    const row = (n: number, name: string) => ({ id: id(n), name, shortName: null, type: "legal" as const, city: null, nameSearch: "", activeCount: 0, archivedCount: 0 });
    const list = buildClientList([row(5, "Nordwind"), row(4, "Ωμέγα"), row(3, "άλφα"), row(2, "Άλφα"), row(9, "Βήτα"), row(1, "Βήτα"), row(6, "acme")]);
    expect(list.clients.map((c) => c.id)).toEqual([id(2), id(3), id(1), id(9), id(4), id(6), id(5)]);
  });

  it("maps the counts", () => {
    const list = ClientListResponse.parse(
      buildClientList([
        { id: id(1), name: "Άλφα", shortName: null, type: "natural", city: null, nameSearch: "αλφα", activeCount: 2, archivedCount: 1 },
        { id: id(2), name: "Βήτα", shortName: "Β", type: "legal", city: "Αθήνα", nameSearch: "βητα", activeCount: 0, archivedCount: 0 },
      ]),
    );
    expect(list.clients.map((c) => [c.name, c.activeMatterCount, c.archivedMatterCount])).toEqual([
      ["Άλφα", 2, 1],
      ["Βήτα", 0, 0],
    ]);
  });
});
