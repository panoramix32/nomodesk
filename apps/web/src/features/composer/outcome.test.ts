import { ApiError } from "@nomodesk/api-client";
import type { TimelineEvent } from "@nomodesk/shared";
import { QueryClient } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

const request = vi.fn();
vi.mock("@/lib/api", () => ({ api: { request: (...args: unknown[]) => request(...args) } }));

import { findSavedCopy, isUnknownOutcome, lookForSavedEntry, snapshotBeforeSave } from "./outcome";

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
    expect(findSavedCopy([event({ id: "old" })], sent, known)).toBeUndefined();
    expect(findSavedCopy([event({ id: "old" }), event({ id: "new" })], sent, known)?.id).toBe("new");
    expect(findSavedCopy([event({ id: "new", authorPersonId: "p2" })], sent, known)).toBeUndefined();
    expect(findSavedCopy([event({ id: "new", occurredOn: "2026-12-13" })], sent, known)).toBeUndefined();
    expect(findSavedCopy([event({ id: "new", note: "Another text." })], sent, known)).toBeUndefined();
  });

  it("compares the text without the spaces around it", () => {
    expect(findSavedCopy([event({ id: "new", note: "  Called the client.\n" })], sent, new Set())?.id).toBe("new");
  });

  it("does not look at any clock, in the match or in the reads around it", async () => {
    const source = readFileSync(join(process.cwd(), "src/features/composer/outcome.ts"), "utf8");
    expect(source).not.toMatch(/Date\.now|new Date|Date\.parse|createdAt/);
    const now = vi.spyOn(Date, "now");
    request.mockResolvedValue({ events: [event({ id: "new" })], nextCursor: null });
    const client = new QueryClient();
    await snapshotBeforeSave(client, "m1");
    const result = await lookForSavedEntry(client, "m1", sent, ["old"]);
    expect(result.status).toBe("found");
    expect(now).not.toHaveBeenCalled();
    now.mockRestore();
  });
});

describe("the list of entries read before the save", () => {
  it("is the cached timeline when there is one, without a request", async () => {
    request.mockReset();
    const client = new QueryClient();
    client.setQueryData(["timeline", "m1"], {
      pages: [{ events: [event({ id: "a" })], nextCursor: null }],
      pageParams: [undefined],
    });
    expect(await snapshotBeforeSave(client, "m1")).toEqual(["a"]);
    expect(request).not.toHaveBeenCalled();
  });

  it("is read from the server when nothing is cached, and is null when that fails", async () => {
    request.mockReset();
    const client = new QueryClient();
    request.mockResolvedValueOnce({ events: [event({ id: "a" }), event({ id: "b" })], nextCursor: null });
    expect(await snapshotBeforeSave(client, "m1")).toEqual(["a", "b"]);
    request.mockRejectedValueOnce(new Error("down"));
    expect(await snapshotBeforeSave(client, "m1")).toBeNull();
  });

  it("makes the check impossible, and says so, when there is no list to compare with", async () => {
    request.mockReset();
    const result = await lookForSavedEntry(new QueryClient(), "m1", sent, null);
    expect(result.status).toBe("uncheckable");
    expect(request).not.toHaveBeenCalled();
  });
});
