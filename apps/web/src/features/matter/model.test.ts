import type { Step, TimelineEvent } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import { flattenTimeline, type TimelinePages } from "./queries";
import { currentStepIndex, orderStandalone } from "./steps/MatterSteps";
import { groupByYear } from "./timeline/grouping";

const event = (id: string, occurredOn: string) => ({ id, occurredOn }) as TimelineEvent;
const step = (id: string, status: "open" | "done") => ({ id, status }) as Step;

describe("groupByYear", () => {
  it("starts a group where the year changes and keeps the order given", () => {
    const groups = groupByYear([event("a", "2026-03-01"), event("b", "2026-01-01"), event("c", "2025-12-31")]);
    expect(groups.map((g) => [g.year, g.events.map((e) => e.id)])).toEqual([
      ["2026", ["a", "b"]],
      ["2025", ["c"]],
    ]);
  });

  it("returns no group for no entry", () => {
    expect(groupByYear([])).toEqual([]);
  });
});

describe("flattenTimeline", () => {
  it("joins the pages in order and drops an entry a refetch repeated", () => {
    const data = {
      pages: [
        { events: [event("a", "2026-03-01"), event("b", "2026-02-01")], nextCursor: "c1" },
        { events: [event("b", "2026-02-01"), event("c", "2026-01-01")], nextCursor: null },
      ],
      pageParams: [undefined, "c1"],
    } as TimelinePages;
    expect(flattenTimeline(data).map((e) => e.id)).toEqual(["a", "b", "c"]);
  });

  it("is empty before the first answer", () => {
    expect(flattenTimeline(undefined)).toEqual([]);
  });
});

describe("chain and standalone order", () => {
  it("finds the first open step of a chain, or none", () => {
    expect(currentStepIndex({ steps: [step("1", "done"), step("2", "open"), step("3", "open")] })).toBe(1);
    expect(currentStepIndex({ steps: [step("1", "done")] })).toBe(-1);
  });

  it("lists open standalone steps before done ones without reordering inside a group", () => {
    const ordered = orderStandalone([step("1", "done"), step("2", "open"), step("3", "done"), step("4", "open")]);
    expect(ordered.map((s) => s.id)).toEqual(["2", "4", "1", "3"]);
  });
});
