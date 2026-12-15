// Builder tests of the rate field: euros typed the Greek way become integer cents, zero is a valid rate.
import { MAX_STORED_CENTS } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import { parseRate, rateText, rateToInput } from "./rate";

describe("the rate field", () => {
  it.each([
    ["125", 12_500],
    ["125,00", 12_500],
    ["1.500", 150_000],
    ["12,5", 1_250],
    ["12.50", 1_250],
    ["110 €", 11_000],
    ["0", 0],
    ["0,00", 0],
  ])("reads %j as %i cents", (typed, cents) => {
    expect(parseRate(typed)).toEqual({ ok: true, cents });
  });

  it.each([
    ["", "empty"],
    ["-5", "negative"],
    ["abc", "format"],
    ["12,345", "decimals"],
  ])("refuses %j as %s", (typed, fault) => {
    expect(parseRate(typed)).toEqual({ ok: false, fault });
  });

  it("refuses a rate above the stored column before any request", () => {
    const tooBig = String(MAX_STORED_CENTS / 100 + 1);
    expect(parseRate(tooBig)).toEqual({ ok: false, fault: "tooLarge" });
  });

  it("shows cents as the field text and the table text, zero as nothing", () => {
    expect(rateToInput(11_000)).toBe("110,00");
    expect(rateToInput(0)).toBe("");
    expect(rateText(12_500)).toBe("125,00 €");
    expect(rateText(0)).toBeNull();
  });
});
