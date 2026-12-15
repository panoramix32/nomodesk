import { MAX_STORED_CENTS, formatMoney, grossCents } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import { DEFAULT_VAT_PERCENT, centsToInput, grossPreview, parseAmount, type MoneyFault } from "./money";

const cents = (text: string): number | MoneyFault => {
  const parsed = parseAmount(text);
  return parsed.ok ? parsed.cents : parsed.fault;
};

describe("parseAmount", () => {
  it.each([
    ["1.200,00", 120_000],
    ["1.200,5", 120_050],
    ["1200", 120_000],
    ["1200,00", 120_000],
    ["1200.00", 120_000],
    ["12,5", 1_250],
    ["12.5", 1_250],
    ["0,01", 1],
    ["0.99", 99],
    ["992,00", 99_200],
    ["1.234.567,89", 123_456_789],
    ["  1.200,00 €  ", 120_000],
    ["1.200,00€", 120_000],
    ["1 200,00", 120_000],
    ["21474836,47", MAX_STORED_CENTS],
  ])("reads %j as %i cents", (text, expected) => {
    expect(cents(text)).toBe(expected);
  });

  it("reads a dot followed by exactly three digits as thousands, the Greek way", () => {
    expect(cents("1.200")).toBe(120_000);
    expect(cents("12.345")).toBe(1_234_500);
  });

  it("gives whole cents for amounts that floating point would get wrong", () => {
    // 0.1 + 0.2 style and 1.005 style cases: the digits are integers, never a float times one hundred.
    expect(cents("1,15")).toBe(115);
    expect(cents("4,35")).toBe(435);
    expect(cents("1.005,10")).toBe(100_510);
    expect(cents("8,2")).toBe(820);
    expect(cents("19.99")).toBe(1_999);
    expect(cents("0,29")).toBe(29);
  });

  it.each([
    ["", "empty"],
    ["   ", "empty"],
    ["-5", "negative"],
    ["-0,50", "negative"],
    ["−5", "negative"],
    [" -1.200,00", "negative"],
    ["0", "zero"],
    ["0,00", "zero"],
    ["0.00", "zero"],
    ["abc", "format"],
    ["12abc", "format"],
    ["1,2,3", "format"],
    ["1.200.5", "format"],
    ["1 2 3 abc", "format"],
    [",5", "format"],
    ["5,", "format"],
    ["--5", "negative"],
    ["€", "empty"],
    ["1e3", "format"],
    ["0x10", "format"],
    ["NaN", "format"],
    ["Infinity", "format"],
    ["+5", "format"],
    ["1,234", "decimals"],
    ["1,2345", "decimals"],
    ["1.200,999", "decimals"],
    ["12.3456", "decimals"],
    ["0.005", "decimals"],
    ["21474836,48", "tooLarge"],
    ["99999999999", "tooLarge"],
  ] as const)("refuses %j as %s", (text, fault) => {
    expect(cents(text)).toBe(fault);
  });

  it("never returns a non-integer, a negative amount or zero", () => {
    for (const text of ["0,01", "1", "12,34", "1.000,01", "999.999,99", "21474836,47"]) {
      const parsed = parseAmount(text);
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        expect(Number.isInteger(parsed.cents)).toBe(true);
        expect(parsed.cents).toBeGreaterThan(0);
        expect(parsed.cents).toBeLessThanOrEqual(MAX_STORED_CENTS);
      }
    }
  });

  it("is the inverse of the input text that centsToInput writes", () => {
    for (const value of [1, 99, 100, 1_250, 99_200, 120_000, 123_456_789, MAX_STORED_CENTS]) {
      expect(cents(centsToInput(value))).toBe(value);
    }
  });
});

describe("centsToInput", () => {
  it("writes the display format without the euro sign", () => {
    expect(centsToInput(99_200)).toBe("992,00");
    expect(centsToInput(120_050)).toBe("1.200,50");
    expect(centsToInput(5)).toBe("0,05");
  });
});

describe("grossPreview", () => {
  it("is the shared gross at 24 per cent", () => {
    expect(DEFAULT_VAT_PERCENT).toBe(24);
    expect(grossPreview(80_000)).toBe(grossCents(80_000, 2400));
    expect(formatMoney(grossPreview(80_000) ?? 0)).toBe("992,00 €");
  });

  it("is null when the gross would not fit the amount the API stores", () => {
    expect(grossPreview(MAX_STORED_CENTS)).toBeNull();
    expect(grossPreview(1_731_841_651)).not.toBeNull();
    expect(grossPreview(1_731_841_652)).toBeNull();
  });
});
