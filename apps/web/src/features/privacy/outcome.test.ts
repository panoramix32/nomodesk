import { ApiError } from "@nomodesk/api-client";
import { describe, expect, it } from "vitest";
import { classifyClientCheck, classifyDeleteFailure, classifyExportFailure } from "./outcome";

const apiError = (status: number, code: string) => new ApiError({ status, code, requestId: "req-1" });

describe("classifyDeleteFailure", () => {
  it("treats no answer and server failures as an unknown outcome", () => {
    expect(classifyDeleteFailure(ApiError.network(new TypeError("offline")))).toEqual({ kind: "unknown" });
    expect(classifyDeleteFailure(apiError(500, "internal"))).toEqual({ kind: "unknown" });
    expect(classifyDeleteFailure(apiError(502, "internal"))).toEqual({ kind: "unknown" });
    expect(classifyDeleteFailure(new Error("boom"))).toEqual({ kind: "unknown" });
  });

  it("puts a 400 on the field and every other refusal on its catalogue key", () => {
    expect(classifyDeleteFailure(apiError(400, "client.confirm-name-mismatch"))).toEqual({ kind: "mismatch" });
    expect(classifyDeleteFailure(apiError(403, "auth.forbidden"))).toEqual({ kind: "refused", codeKey: "auth_forbidden", requestId: "req-1" });
    expect(classifyDeleteFailure(apiError(404, "not-found"))).toEqual({ kind: "refused", codeKey: "not_found", requestId: "req-1" });
    expect(classifyDeleteFailure(apiError(503, "storage.unavailable"))).toEqual({
      kind: "refused",
      codeKey: "storage_unavailable",
      requestId: "req-1",
    });
  });
});

describe("classifyClientCheck", () => {
  it("reads 404 as gone, a card as present and anything else as still unknown", () => {
    expect(classifyClientCheck({ ok: false, error: apiError(404, "not-found") })).toBe("gone");
    expect(classifyClientCheck({ ok: true })).toBe("present");
    expect(classifyClientCheck({ ok: false, error: apiError(500, "internal") })).toBe("unknown");
    expect(classifyClientCheck({ ok: false, error: ApiError.network(null) })).toBe("unknown");
    expect(classifyClientCheck({ ok: false, error: apiError(403, "auth.forbidden") })).toBe("unknown");
  });

  it("never reads a 400 as gone: the request was invalid, which says nothing about the client", () => {
    expect(classifyClientCheck({ ok: false, error: apiError(400, "validation") })).toBe("unknown");
  });
});

describe("classifyExportFailure", () => {
  it("names the hourly limit, keeps other refusals by code and calls a broken body incomplete", () => {
    expect(classifyExportFailure(apiError(429, "rate-limited"))).toEqual({ kind: "rateLimited" });
    expect(classifyExportFailure(apiError(403, "auth.forbidden"))).toEqual({ kind: "refused", codeKey: "auth_forbidden", requestId: "req-1" });
    expect(classifyExportFailure(new TypeError("terminated"))).toEqual({ kind: "incomplete" });
  });
});
