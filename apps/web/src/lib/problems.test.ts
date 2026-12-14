import { ApiError } from "@nomodesk/api-client";
import { describe, expect, it } from "vitest";
import { describeProblem, isUnauthenticated, problemKey } from "./problems";

describe("problem helpers", () => {
  it("turns a problem code into a catalogue key", () => {
    expect(problemKey("matter.has-open-steps")).toBe("matter_has_open_steps");
    expect(problemKey("not-found")).toBe("not_found");
    expect(problemKey("internal")).toBe("internal");
  });

  it("reads code and request id from an ApiError and nothing else", () => {
    const error = new ApiError({ status: 500, code: "internal", requestId: "req-9", title: "secret title" });
    expect(describeProblem(error)).toEqual({ codeKey: "internal", requestId: "req-9", status: 500 });
  });

  it("describes a plain exception without a code", () => {
    expect(describeProblem(new Error("boom"))).toEqual({ codeKey: null, requestId: "", status: 0 });
    expect(describeProblem(null)).toEqual({ codeKey: null, requestId: "", status: 0 });
  });

  it("recognises an unauthenticated answer", () => {
    expect(isUnauthenticated(new ApiError({ status: 401, code: "auth.unauthenticated", requestId: "" }))).toBe(true);
    expect(isUnauthenticated(new ApiError({ status: 403, code: "auth.forbidden", requestId: "" }))).toBe(false);
    expect(isUnauthenticated(new Error("x"))).toBe(false);
  });
});
