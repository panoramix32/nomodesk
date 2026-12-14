import { ApiError } from "@nomodesk/api-client";
import { describe, expect, it } from "vitest";
import { makeQueryClient, shouldRetry } from "./query-client";

const problem = (status: number) => new ApiError({ status, code: `http.${status}`, requestId: "" });

describe("query retry policy", () => {
  it("retries a network failure or a server error once", () => {
    expect(shouldRetry(0, problem(0))).toBe(true);
    expect(shouldRetry(0, problem(503))).toBe(true);
    expect(shouldRetry(1, problem(503))).toBe(false);
  });

  it("never retries a client error or an unknown failure", () => {
    expect(shouldRetry(0, problem(401))).toBe(false);
    expect(shouldRetry(0, problem(404))).toBe(false);
    expect(shouldRetry(0, new Error("x"))).toBe(false);
  });

  it("builds a client that does not refetch on window focus", () => {
    expect(makeQueryClient().getDefaultOptions().queries?.refetchOnWindowFocus).toBe(false);
  });
});
