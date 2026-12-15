// Builder tests of the write-error classification: what may have been committed is never reported as a refusal.
import { ApiError, INVALID_RESPONSE_CODE } from "@nomodesk/api-client";
import { describe, expect, it } from "vitest";
import { classifyWriteError } from "./problem";

const make = (status: number, code: string, extra: Partial<ConstructorParameters<typeof ApiError>[0]> = {}) =>
  new ApiError({ status, code, requestId: "req-1", ...extra });

describe("classifying a failed client write", () => {
  it("treats an unreadable success answer as unknown, because the server may have committed", () => {
    expect(classifyWriteError(make(201, INVALID_RESPONSE_CODE))).toEqual({ kind: "unknown" });
    expect(classifyWriteError(make(200, INVALID_RESPONSE_CODE))).toEqual({ kind: "unknown" });
  });

  it("treats any status below 400 as unknown", () => {
    expect(classifyWriteError(make(302, "something"))).toEqual({ kind: "unknown" });
  });

  it("keeps no answer and server faults unknown", () => {
    expect(classifyWriteError(make(0, "network.unreachable"))).toEqual({ kind: "unknown" });
    expect(classifyWriteError(make(503, "internal"))).toEqual({ kind: "unknown" });
  });

  it("keeps refusals refused and named fields as fields", () => {
    const refused = make(403, "auth.forbidden");
    expect(classifyWriteError(refused)).toEqual({ kind: "refused", error: refused });
    expect(classifyWriteError(make(400, "validation", { errors: [{ path: "name", code: "required" }] }))).toEqual({
      kind: "fields",
      fields: ["name"],
    });
    expect(classifyWriteError(new Error("boom"))).toEqual({ kind: "refused", error: null });
  });
});
