import { TimelineEventSchema } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import { decodeTimelineCursor } from "./cursor.js";
import { buildTimelinePage, hhmm, toTimelineEvent, type TimelineEventRow } from "./service.js";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function row(n: number, overrides: Partial<TimelineEventRow> = {}): TimelineEventRow {
  return {
    id: uuid(n), matterId: uuid(900), occurredOn: "2026-12-14", startTime: "10:00", endTime: "10:30", minutes: 30,
    kind: "note", note: "σημείωση", authorPersonId: uuid(700), authorName: "Α Β", authorInitials: "ΑΒ", authorKind: "user",
    billable: true, rateCents: 15000, source: "composer", sourceActionId: null, createdBy: uuid(700),
    createdAt: new Date("2026-12-14T07:00:00.123Z"), createdAtMicro: "2026-12-14T07:00:00.123456Z",
    updatedAt: new Date("2026-12-14T07:00:00.123Z"), ...overrides,
  };
}

describe("toTimelineEvent", () => {
  it("rounds the amount half up from minutes and the rate snapshot and satisfies the contract", () => {
    const event = toTimelineEvent(row(1, { minutes: 45, rateCents: 15000 }));
    expect(event.amountCents).toBe(11250);
    expect(toTimelineEvent(row(2, { minutes: 1, rateCents: 30 })).amountCents).toBe(1);
    expect(TimelineEventSchema.parse(event)).toEqual(event);
  });

  it("shows a missing note as an empty string and carries links and files", () => {
    const event = toTimelineEvent(
      row(1, { note: null }),
      [{ id: uuid(5), eventId: uuid(1), url: "https://example.test/x", label: null, kind: "other" }],
      [],
    );
    expect(event.note).toBe("");
    expect(event.links).toEqual([{ id: uuid(5), url: "https://example.test/x", label: null, kind: "other" }]);
    expect(event.attachments).toEqual([]);
  });
});

describe("buildTimelinePage", () => {
  const rows = [row(1), row(2, { startTime: null, endTime: null }), row(3)];

  it("returns every row and no cursor when the page is not full", () => {
    const page = buildTimelinePage(rows, [], [], 3);
    expect(page.events).toHaveLength(3);
    expect(page.nextCursor).toBeNull();
  });

  it("cuts the extra row and carries the sort key of the last shown row", () => {
    const page = buildTimelinePage(rows, [], [], 2);
    expect(page.events.map((e) => e.id)).toEqual([uuid(1), uuid(2)]);
    expect(decodeTimelineCursor(page.nextCursor as string)).toEqual({
      on: "2026-12-14", time: null, at: "2026-12-14T07:00:00.123456Z", id: uuid(2),
    });
  });
});

describe("hhmm", () => {
  it("cuts the seconds of a time", () => {
    expect(hhmm("09:05:00")).toBe("09:05");
    expect(hhmm(null)).toBeNull();
  });
});
