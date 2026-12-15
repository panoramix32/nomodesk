// Builder tests of the classification of a failed category write: what may have been committed is never a refusal.
import { ApiError, INVALID_RESPONSE_CODE } from "@nomodesk/api-client";
import { PROBLEM_CODES } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import { classifyWriteError } from "./problem";

const make = (status: number, code: string, extra: Partial<ConstructorParameters<typeof ApiError>[0]> = {}) =>
  new ApiError({ status, code, requestId: "req-1", ...extra });

describe("classifying a failed category write", () => {
  it("treats no answer, a server fault and an unreadable success as unknown", () => {
    expect(classifyWriteError(make(0, "network.unreachable"))).toEqual({ kind: "unknown" });
    expect(classifyWriteError(make(503, "internal"))).toEqual({ kind: "unknown" });
    expect(classifyWriteError(make(201, INVALID_RESPONSE_CODE))).toEqual({ kind: "unknown" });
  });

  it("puts a duplicate name on the name field", () => {
    expect(classifyWriteError(make(409, PROBLEM_CODES.categoryDuplicateName))).toEqual({
      kind: "fields",
      fields: ["name"],
      duplicate: true,
    });
  });

  it("puts named validation errors on their fields, in form order", () => {
    const error = make(400, PROBLEM_CODES.validation, {
      errors: [
        { path: "groupName", code: "required" },
        { path: "name", code: "too-long" },
      ],
    });
    expect(classifyWriteError(error)).toEqual({ kind: "fields", fields: ["name", "groupName"], duplicate: false });
  });

  it("keeps other refusals as refusals, also a validation error that names no known field", () => {
    const forbidden = make(403, PROBLEM_CODES.forbidden);
    expect(classifyWriteError(forbidden)).toEqual({ kind: "refused", error: forbidden });
    const unnamed = make(400, PROBLEM_CODES.validation, { errors: [{ path: "other", code: "x" }] });
    expect(classifyWriteError(unnamed)).toEqual({ kind: "refused", error: unnamed });
    expect(classifyWriteError(new Error("boom"))).toEqual({ kind: "refused", error: null });
  });
});
