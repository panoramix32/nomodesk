import { describe, expect, it } from "vitest";
import { AppError } from "../../lib/problem.js";
import { decodeTimelineCursor, encodeTimelineCursor } from "./cursor.js";

const id = "0192f3a0-0000-7000-8000-000000000001";
const position = { on: "2026-12-14", time: "09:30", at: "2026-12-14T07:00:00.123456Z", id };

describe("timeline cursor", () => {
  it("round-trips the sort key with microsecond precision", () => {
    expect(decodeTimelineCursor(encodeTimelineCursor(position))).toEqual(position);
  });

  it("round-trips an entry without a start time", () => {
    const untimed = { ...position, time: null };
    expect(decodeTimelineCursor(encodeTimelineCursor(untimed))).toEqual(untimed);
  });

  it("lower-cases the id", () => {
    const upper = { ...position, id: id.toUpperCase() };
    expect(decodeTimelineCursor(encodeTimelineCursor(upper)).id).toBe(id);
  });

  const raw = (value: unknown) => Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
  it.each([
    ["not base64 json", "%%%"],
    ["not an object", raw("x")],
    ["a date that does not exist", raw({ ...position, on: "2026-13-45" })],
    ["a time out of range", raw({ ...position, time: "25:00" })],
    ["a millisecond instant", raw({ ...position, at: "2026-12-14T07:00:00.123Z" })],
    ["an instant that does not exist", raw({ ...position, at: "2026-02-31T07:00:00.123456Z" })],
    ["an id that is not a uuid", raw({ ...position, id: "1" })],
    ["a missing time member", raw({ on: position.on, at: position.at, id })],
  ])("refuses %s with 400 pagination.invalid-cursor", (_name, cursor) => {
    try {
      decodeTimelineCursor(cursor);
      expect.unreachable("the cursor must be refused");
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({ status: 400, code: "pagination.invalid-cursor" });
    }
  });
});
