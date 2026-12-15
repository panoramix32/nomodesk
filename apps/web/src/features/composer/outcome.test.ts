import { ApiError } from "@nomodesk/api-client";
import type { TimelineEvent } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import { RECENT_MS, findSavedCopy, isUnknownOutcome } from "./outcome";

const NOW = Date.parse("2026-12-14T10:00:00.000Z");
const sent = { authorPersonId: "p1", occurredOn: "2026-12-14", note: "Called the client." };

function event(change: Partial<TimelineEvent>): TimelineEvent {
  return {
    id: "e1",
    matterId: "m1",
    occurredOn: "2026-12-14",
    note: "Called the client.",
    authorPersonId: "p1",
    createdAt: "2026-12-14T10:00:30.000Z",
    ...change,
  } as TimelineEvent;
}

describe("which failures leave the outcome unknown", () => {
  const refusal = (status: number) => new ApiError({ status, code: "x", requestId: "r" });
  it("is a lost answer or a server error, not a refusal", () => {
    expect(isUnknownOutcome(new ApiError({ status: 0, code: "network.unreachable", requestId: "" }))).toBe(true);
    expect(isUnknownOutcome(new TypeError("fetch failed"))).toBe(true);
    expect(isUnknownOutcome(refusal(500))).toBe(true);
    expect(isUnknownOutcome(refusal(503))).toBe(true);
    for (const status of [400, 403, 404, 409, 422, 429]) expect(isUnknownOutcome(refusal(status))).toBe(false);
  });
});

describe("finding the entry that was sent", () => {
  it("matches author, date and text, and ignores an entry that was already there", () => {
    const known = new Set(["old"]);
    expect(findSavedCopy([event({ id: "old" })], sent, known, NOW)).toBeUndefined();
    expect(findSavedCopy([event({ id: "old" }), event({ id: "new" })], sent, known, NOW)?.id).toBe("new");
    expect(findSavedCopy([event({ id: "new", authorPersonId: "p2" })], sent, known, NOW)).toBeUndefined();
    expect(findSavedCopy([event({ id: "new", occurredOn: "2026-12-13" })], sent, known, NOW)).toBeUndefined();
    expect(findSavedCopy([event({ id: "new", note: "Another text." })], sent, known, NOW)).toBeUndefined();
  });

  it("compares the text without the spaces around it", () => {
    expect(findSavedCopy([event({ id: "new", note: "  Called the client.\n" })], sent, new Set(), NOW)?.id).toBe("new");
  });

  it("without a list of what was there, takes only an entry created shortly before the save", () => {
    const recent = event({ id: "r", createdAt: new Date(NOW - RECENT_MS + 1000).toISOString() });
    const old = event({ id: "o", createdAt: new Date(NOW - RECENT_MS - 1000).toISOString() });
    expect(findSavedCopy([old], sent, null, NOW)).toBeUndefined();
    expect(findSavedCopy([old, recent], sent, null, NOW)?.id).toBe("r");
  });
});
