import type { RegisterLine, RegisterResponse } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import { filterPicker, orderForPicker } from "./MatterPicker";

const line = (code: string, due: string | null, extra: Partial<RegisterLine> = {}): RegisterLine =>
  ({
    id: `id-${code}`,
    code,
    title: `Title ${code}`,
    clientId: "c1",
    clientName: "Client",
    clientShortName: null,
    categoryId: "k1",
    categoryName: "Category",
    leadPersonId: "p1",
    openedOn: "2026-01-01",
    lastEventOn: null,
    lastEventKind: null,
    lastEventAuthorName: null,
    lastEventAuthorInitials: null,
    nextStep: due
      ? {
          id: `s-${code}`,
          matterId: `id-${code}`,
          matterCode: code,
          title: "Step",
          dueOn: due,
          isDeadline: false,
          anchorLabel: null,
          ownerPersonId: "p1",
          ownerName: "Owner",
          ownerInitials: "O",
          chainPosition: null,
          chainLength: null,
        }
      : null,
    ...extra,
  }) as RegisterLine;

const register = (groups: RegisterLine[][]): RegisterResponse =>
  ({
    businessDate: "2026-12-14",
    dueCounts: { overdue: 0, today: 0 },
    groupBy: "client",
    categoryId: null,
    groups: groups.map((matters, index) => ({
      id: `g${index}`,
      name: `G${index}`,
      subtitle: null,
      archivedCount: 0,
      matters,
    })),
    clientsWithoutActiveMatter: [],
    categoryIndex: [],
    totalActive: 0,
  }) as RegisterResponse;

describe("orderForPicker", () => {
  it("puts overdue and due-today matters first by date then code, and the rest by code, across groups", () => {
    const answer = register([
      [line("F-2026/030", null), line("F-2026/020", "2026-12-14")],
      [line("F-2026/010", "2026-12-20"), line("F-2026/040", "2026-12-10"), line("F-2026/015", "2026-12-14")],
    ]);
    expect(orderForPicker(answer).map((entry) => entry.line.code)).toEqual([
      "F-2026/040",
      "F-2026/015",
      "F-2026/020",
      "F-2026/010",
      "F-2026/030",
    ]);
    expect(orderForPicker(answer).map((entry) => entry.hot)).toEqual([true, true, true, false, false]);
  });

  it("decides what is overdue from the answer's business date, not from the clock", () => {
    const answer = {
      ...register([[line("F-2026/001", "2031-03-02")]]),
      businessDate: "2031-03-03",
    } as RegisterResponse;
    expect(orderForPicker(answer)[0]?.hot).toBe(true);
  });
});

describe("filterPicker", () => {
  it("matches code, title and client name without accents, case or final sigma", () => {
    const entries = orderForPicker(
      register([
        [
          line("F-2026/001", null, { clientName: "Ραφαηλίδης", title: "Κληρονομιά" }),
          line("F-2026/002", null, { clientName: "Other" }),
        ],
      ]),
    );
    expect(filterPicker(entries, "ΡΑΦΑΗΛΙΔΗΣ").map((e) => e.line.code)).toEqual(["F-2026/001"]);
    expect(filterPicker(entries, "κληρονομια").map((e) => e.line.code)).toEqual(["F-2026/001"]);
    expect(filterPicker(entries, "2026/002").map((e) => e.line.code)).toEqual(["F-2026/002"]);
    expect(filterPicker(entries, "  ").length).toBe(2);
    expect(filterPicker(entries, "zzz")).toEqual([]);
  });
});
