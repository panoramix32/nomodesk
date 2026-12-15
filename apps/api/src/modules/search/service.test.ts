// Unit tests of the lookup read model: counts, next steps only for active matters, the business date and the mode.
import { describe, expect, it } from "vitest";
import type { StepSummaryRow } from "../matters/service.js";
import type { LookupClientRow, LookupMatterRow } from "./repo.js";
import { buildLookup } from "./service.js";

const client = (id: string, name: string): LookupClientRow => ({ id, name, shortName: null, city: null });
const matter = (id: string, status: "active" | "archived", clientId = "c1"): LookupMatterRow => ({
  id,
  code: `Φ-2026/${id}`,
  title: `Φάκελος ${id}`,
  status,
  clientId,
  clientName: "Πελάτης",
  clientShortName: null,
  categoryName: "Ενοχικό",
  openedOn: "2026-01-01",
});
const step = (matterId: string, chainPosition: number | null, chainLength: number | null): StepSummaryRow => ({
  id: `s-${matterId}`,
  matterId,
  matterCode: `Φ-2026/${matterId}`,
  title: "Βήμα",
  dueOn: "2026-12-14",
  isDeadline: false,
  anchorLabel: null,
  ownerPersonId: "p1",
  ownerName: "Μαρία",
  ownerInitials: "ΜΜ",
  chainPosition,
  chainLength,
});

describe("buildLookup", () => {
  it("carries the business date and mode, counts per client (zero without matters) and the step of each active matter", () => {
    const answer = buildLookup({
      businessDate: "2026-12-14",
      mode: "search",
      clients: [client("c1", "Α"), client("c2", "Β")],
      counts: [{ clientId: "c1", activeCount: 2, archivedCount: 3 }],
      matters: [matter("001", "active"), matter("002", "archived")],
      nextSteps: [step("001", 4, 6), step("002", null, null)],
    });
    expect(answer.businessDate).toBe("2026-12-14");
    expect(answer.mode).toBe("search");
    expect(answer.clients.map((c) => [c.activeMatterCount, c.archivedMatterCount])).toEqual([[2, 3], [0, 0]]);
    expect(answer.matters[0]?.nextStep).toMatchObject({ chainPosition: 4, chainLength: 6 });
    expect(answer.matters[1]?.nextStep).toBeNull();
  });

  it("answers every client with a next step that is present and null, as the shared LookupClient requires", () => {
    const answer = buildLookup({
      businessDate: "2026-12-14",
      mode: "search",
      clients: [client("c1", "Α")],
      counts: [{ clientId: "c1", activeCount: 1, archivedCount: 0 }],
      matters: [matter("001", "active")],
      nextSteps: [step("001", 1, 2)],
    });
    expect(answer.clients.map((c) => c.nextStep)).toEqual([null]);
    expect(answer.clients[0]).toHaveProperty("nextStep", null);
  });

  it("gives a standalone step null for both chain fields", () => {
    const answer = buildLookup({
      businessDate: "2026-12-14",
      mode: "recent",
      clients: [],
      counts: [],
      matters: [matter("001", "active")],
      nextSteps: [step("001", null, null)],
    });
    expect(answer.mode).toBe("recent");
    expect(answer.matters[0]?.nextStep).toMatchObject({ chainPosition: null, chainLength: null });
  });
});
