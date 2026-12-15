import { ApiError, INVALID_RESPONSE_CODE } from "@nomodesk/api-client";
import { describe, expect, it } from "vitest";
import { INVOICE_PATHS, PAYMENT_PATHS, classifyWrite, isUnknownOutcome } from "./problems";

const failure = (status: number, code: string, errors?: { path: string; code: string }[]) =>
  new ApiError({ status, code, requestId: "r-1", ...(errors ? { errors } : {}) });

describe("classifyWrite", () => {
  it("treats no answer, a server fault and an unreadable answer as unknown: the row may exist", () => {
    expect(classifyWrite(ApiError.network(new Error("offline")), INVOICE_PATHS)).toEqual({ kind: "unknown" });
    expect(classifyWrite(failure(500, "internal"), INVOICE_PATHS)).toEqual({ kind: "unknown" });
    expect(classifyWrite(failure(503, "http.503"), PAYMENT_PATHS)).toEqual({ kind: "unknown" });
    expect(classifyWrite(failure(201, INVALID_RESPONSE_CODE), INVOICE_PATHS)).toEqual({ kind: "unknown" });
    expect(isUnknownOutcome(failure(502, "http.502"))).toBe(true);
  });

  it("maps 400 field errors onto the fields of the invoice form", () => {
    const outcome = classifyWrite(
      failure(400, "validation.failed", [
        { path: "netCents", code: "amount.too-large" },
        { path: "externalNumber", code: "control-character" },
        { path: "externalNumber", code: "encoding" },
      ]),
      INVOICE_PATHS,
    );
    expect(outcome).toEqual({ kind: "fields", codes: { net: "amount.too-large", number: "control-character" } });
  });

  it("maps 400 field errors onto the fields of the receipt form", () => {
    const outcome = classifyWrite(failure(400, "validation.failed", [{ path: "amountCents", code: "amount.too-large" }]), PAYMENT_PATHS);
    expect(outcome).toEqual({ kind: "fields", codes: { amount: "amount.too-large" } });
  });

  it("puts a duplicate number on the number field and an excess payment on the amount field", () => {
    expect(classifyWrite(failure(409, "invoice.duplicate-number"), INVOICE_PATHS)).toEqual({
      kind: "fields",
      codes: { number: "invoice.duplicate-number" },
    });
    expect(classifyWrite(failure(400, "payment.exceeds-balance"), PAYMENT_PATHS)).toEqual({
      kind: "fields",
      codes: { amount: "payment.exceeds-balance" },
    });
  });

  it("refuses anything else: nothing was stored and the alert offers a new attempt", () => {
    const forbidden = failure(403, "auth.forbidden");
    expect(classifyWrite(forbidden, INVOICE_PATHS)).toEqual({ kind: "refused", error: forbidden });
    const unnamed = failure(400, "validation.failed", [{ path: "vatRateBp", code: "too_big" }]);
    expect(classifyWrite(unnamed, INVOICE_PATHS)).toEqual({ kind: "refused", error: unnamed });
    expect(classifyWrite(new Error("x"), INVOICE_PATHS)).toEqual({ kind: "refused", error: null });
  });
});
