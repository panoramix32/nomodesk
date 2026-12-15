import { describe, expect, it } from "vitest";
import { createEventDeleteHooks, runAfterCommit } from "./hooks.js";
import { orderedLinkIds } from "./repo.js";
import { buildPatch, canModifyEvent, mergeTimes, minutesOf, toNewLinks } from "./rules.js";

const composer = { startTime: "10:00", endTime: "11:00", minutes: 60, source: "composer" as const };
const quick = { startTime: null, endTime: null, minutes: 45, source: "quick" as const };

describe("canModifyEvent", () => {
  it("allows the creator and an admin, nobody else", () => {
    expect(canModifyEvent({ personId: "a", isAdmin: false }, { createdBy: "a" })).toBe(true);
    expect(canModifyEvent({ personId: "b", isAdmin: true }, { createdBy: "a" })).toBe(true);
    expect(canModifyEvent({ personId: "b", isAdmin: false }, { createdBy: "a" })).toBe(false);
  });
});

describe("mergeTimes and minutesOf", () => {
  it("keeps a stored time that the edit does not name", () => {
    expect(mergeTimes(composer, { endTime: "12:30" })).toEqual({ startTime: "10:00", endTime: "12:30" });
    expect(minutesOf("10:00", "12:30")).toBe(150);
    expect(minutesOf(null, null)).toBe(0);
  });

  it("refuses a half range, an empty range and an end before the start, naming the field", () => {
    expect(() => mergeTimes(composer, { startTime: null })).toThrowError(/end-required|validation/);
    expect(() => mergeTimes(composer, { endTime: "10:00" })).toThrow();
    expect(() => mergeTimes(composer, { endTime: "09:00" })).toThrow();
    expect(() => mergeTimes({ startTime: null, endTime: null }, { endTime: "09:00" })).toThrow();
    try {
      mergeTimes(composer, { endTime: "09:00" });
    } catch (error) {
      expect(error).toMatchObject({ status: 400, extra: { errors: [{ path: "endTime", code: "time.end-before-start" }] } });
    }
  });

  it("accepts clearing both times", () => {
    expect(mergeTimes(composer, { startTime: null, endTime: null })).toEqual({ startTime: null, endTime: null });
  });
});

describe("buildPatch", () => {
  it("names only the fields sent, and recomputes minutes from the times without touching the rate", () => {
    const built = buildPatch(composer, { note: "x", endTime: "10:30" }, false);
    expect(built.patch).toEqual({ note: "x", startTime: "10:00", endTime: "10:30", minutes: 30 });
    expect(built.fields).toEqual(["endTime", "minutes", "note"]);
    expect("rateCents" in built.patch).toBe(false);
  });

  it("changes the date alone without touching minutes or rate", () => {
    expect(buildPatch(composer, { occurredOn: "2026-12-01" }, false)).toEqual({ patch: { occurredOn: "2026-12-01" }, fields: ["occurredOn"] });
  });

  it("zeroes the minutes of a composer entry whose times are cleared and keeps those of a quick entry", () => {
    expect(buildPatch(composer, { startTime: null, endTime: null }, false).patch.minutes).toBe(0);
    expect(buildPatch(quick, { startTime: null, endTime: null }, false).patch.minutes).toBeUndefined();
    expect(buildPatch(quick, { startTime: "09:00", endTime: "09:20" }, false).patch.minutes).toBe(20);
  });

  it("forces an external author's entry to non-billable at rate 0", () => {
    expect(buildPatch(composer, { billable: true, rateCents: 7000 }, true).patch).toEqual({ billable: false, rateCents: 0 });
    expect(buildPatch(composer, { billable: false, rateCents: 7000 }, false).patch).toEqual({ billable: false, rateCents: 7000 });
  });

  it("lists links by name and nothing else, and an empty edit has no fields", () => {
    expect(buildPatch(composer, { links: [{ url: "https://a.test" }] }, false)).toEqual({ patch: {}, fields: ["links"] });
    expect(buildPatch(composer, {}, false)).toEqual({ patch: {}, fields: [] });
  });
});

describe("toNewLinks", () => {
  it("infers the kind, trims the label and stores a blank label as none", () => {
    expect(
      toNewLinks([
        { url: "https://www.dropbox.com/s/a", label: "  Φάκελος  " },
        { url: "message://%3Cx@y%3E", label: "   " },
        { url: "https://example.test/z" },
      ]),
    ).toEqual([
      { url: "https://www.dropbox.com/s/a", label: "Φάκελος", kind: "dropbox" },
      { url: "message://%3Cx@y%3E", label: null, kind: "email" },
      { url: "https://example.test/z", label: null, kind: "other" },
    ]);
  });
});

describe("orderedLinkIds", () => {
  it("returns valid, distinct version 4 uuids that sort in the order given", () => {
    const ids = orderedLinkIds(10);
    expect(new Set(ids).size).toBe(10);
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect([...ids].sort()).toEqual(ids);
  });
});

describe("createEventDeleteHooks", () => {
  it("runs the hooks in the order added and stops at the first failure", async () => {
    const hooks = createEventDeleteHooks();
    const order: string[] = [];
    hooks.add(async (_tx, id) => void order.push(`a:${id}`));
    hooks.add(async () => {
      throw new Error("boom");
    });
    hooks.add(async () => void order.push("c"));
    expect(hooks.size).toBe(3);
    await expect(hooks.run({} as never, "e1")).rejects.toThrow("boom");
    expect(order).toEqual(["a:e1"]);
  });

  it("collects the after-commit callbacks in order and ignores hooks that return nothing", async () => {
    const hooks = createEventDeleteHooks();
    const cb1 = async () => {};
    const cb2 = async () => {};
    hooks.add(async () => cb1);
    hooks.add(async () => undefined);
    hooks.add(async () => cb2);
    expect(await hooks.run({} as never, "e1")).toEqual([cb1, cb2]);
  });
});

describe("runAfterCommit", () => {
  it("runs every callback in order, reporting a failure by index without stopping", async () => {
    const ran: number[] = [];
    const failed: number[] = [];
    await runAfterCommit(
      [
        async () => void ran.push(0),
        async () => {
          throw new Error("x");
        },
        async () => void ran.push(2),
      ],
      (index) => failed.push(index),
    );
    expect(ran).toEqual([0, 2]);
    expect(failed).toEqual([1]);
  });
});
