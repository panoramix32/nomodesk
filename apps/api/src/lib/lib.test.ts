import { describe, expect, it } from "vitest";
import { createClock } from "./clock.js";
import { decodeCursor, encodeCursor, pageOf, pageSize } from "./pagination.js";
import { AppError, problem, problemBody } from "./problem.js";

describe("createClock", () => {
  it("pins now() and today() to FIXED_NOW in Europe/Athens", () => {
    const clock = createClock("2026-12-14T23:30:00Z");
    expect(clock.now().toISOString()).toBe("2026-12-14T23:30:00.000Z");
    // 01:30 on the 15th in Athens (UTC+2 in winter).
    expect(clock.today()).toBe("2026-12-15");
  });

  it("returns a fresh Date each call so callers cannot move the pinned instant", () => {
    const clock = createClock("2026-12-14T09:00:00+02:00");
    clock.now().setFullYear(2000);
    expect(clock.now().getUTCFullYear()).toBe(2026);
  });

  it("follows the system time without FIXED_NOW", () => {
    const clock = createClock();
    expect(Math.abs(clock.now().getTime() - Date.now())).toBeLessThan(1000);
  });

  it("rejects an invalid instant", () => {
    expect(() => createClock("not a date")).toThrow(RangeError);
  });
});

describe("problem", () => {
  it("builds an AppError with status, code and extras", () => {
    const err = problem(409, "matter.archived", { detail: "x" });
    expect(err).toBeInstanceOf(AppError);
    expect(err.status).toBe(409);
    expect(err.code).toBe("matter.archived");
  });

  it("refuses a non-error status", () => {
    expect(() => problem(200, "ok")).toThrow(RangeError);
  });

  it("renders RFC 9457 members and keeps the core members from being overridden", () => {
    const body = problemBody(404, "not-found", "req-1", { status: 200, code: "x", detail: "gone", retryAfter: 5 });
    expect(body).toEqual({
      type: "about:blank",
      title: "Not Found",
      status: 404,
      code: "not-found",
      requestId: "req-1",
      detail: "gone",
    });
  });
});

describe("pagination", () => {
  const id = "00000000-0000-4000-8000-0000000000c1";

  it("round-trips a cursor", () => {
    const cursor = encodeCursor({ at: "2026-12-14T07:00:00.000Z", id });
    expect(decodeCursor(cursor)).toEqual({ at: "2026-12-14T07:00:00.000Z", id });
  });

  it.each(["", "not-base64-json", Buffer.from('{"at":"x","id":"y"}').toString("base64url")])(
    "answers 400 for the tampered cursor %j",
    (cursor) => {
      expect(() => decodeCursor(cursor)).toThrow(expect.objectContaining({ status: 400, code: "pagination.invalid-cursor" }));
    },
  );

  it("caps the page size", () => {
    expect(pageSize(undefined, 50, 100)).toBe(50);
    expect(pageSize(500, 50, 100)).toBe(100);
    expect(pageSize(0, 50, 100)).toBe(1);
  });

  it("returns the next cursor only when a further row exists", () => {
    const rows = [1, 2, 3].map((n) => ({ at: `2026-12-1${n}T00:00:00.000Z`, id }));
    expect(pageOf(rows, 3, (r) => r).nextCursor).toBeNull();
    const page = pageOf(rows, 2, (r) => r);
    expect(page.items).toHaveLength(2);
    expect(decodeCursor(page.nextCursor as string).at).toBe("2026-12-12T00:00:00.000Z");
  });
});
