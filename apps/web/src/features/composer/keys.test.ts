// Builder tests of the key rule of a draft: the same serialised body keeps the key, any other body gets a new one.
import type { CreateEventRequest } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import { keyFor } from "./keys";

const request = (note: string): CreateEventRequest => ({ occurredOn: "2026-12-16", kind: "note", note, billable: true });

describe("keyFor", () => {
  it("makes a key that fits the shared key rule when nothing is kept", () => {
    const made = keyFor(null, request("a"));
    expect(made.key).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
  });

  it("keeps the key for an equal body and makes a new one for a changed body", () => {
    const first = keyFor(null, request("a"));
    expect(keyFor(first, request("a"))).toBe(first);
    const changed = keyFor(first, request("ab"));
    expect(changed.key).not.toBe(first.key);
    expect(changed.body).toBe(JSON.stringify(request("ab")));
  });

  it("makes a different key for each draft", () => {
    expect(keyFor(null, request("a")).key).not.toBe(keyFor(null, request("a")).key);
  });
});
