import { describe, expect, it } from "vitest";
import {
  formatDate,
  formatDateLong,
  formatDateShort,
  formatHours,
  formatMinutes,
  formatMoney,
  formatTime,
  parseDateInput,
  parseMoneyInput,
} from "./format.js";

describe("date and time formats", () => {
  it("formats civil dates", () => {
    expect(formatDate("2026-12-14")).toBe("14/12/2026");
    expect(formatDateShort("2026-12-14")).toBe("14/12");
    expect(formatDateLong("2026-12-14")).toBe("Δευτέρα 14 Δεκεμβρίου 2026");
    expect(formatDateLong("2027-05-02")).toBe("Κυριακή 2 Μαΐου 2027");
  });

  it("formats instants in Athens time", () => {
    expect(formatDate("2026-12-14T22:30:00Z")).toBe("15/12/2026");
    expect(formatTime("2026-12-14T12:05:00.000Z")).toBe("14:05");
  });

  it("formats times of day", () => {
    expect(formatTime("14:05")).toBe("14:05");
    expect(formatTime("09:30:00")).toBe("09:30");
    expect(() => formatTime("nonsense")).toThrow(RangeError);
    expect(() => formatDate("nonsense")).toThrow(RangeError);
  });
});

describe("money and duration formats", () => {
  it("formats cents as euros", () => {
    expect(formatMoney(123_450)).toBe("1.234,50 €");
    expect(formatMoney(0)).toBe("0,00 €");
    expect(formatMoney(5)).toBe("0,05 €");
    expect(formatMoney(764_720)).toBe("7.647,20 €");
    expect(formatMoney(123_456_789)).toBe("1.234.567,89 €");
    expect(formatMoney(-2_500)).toBe("-25,00 €");
    expect(formatMoney(123_450, { whole: true })).toBe("1.235 €");
  });

  it("formats durations", () => {
    expect(formatMinutes(75)).toBe("1 ώ 15′");
    expect(formatMinutes(45)).toBe("45′");
    expect(formatMinutes(60)).toBe("1 ώ");
    expect(formatMinutes(0)).toBe("0′");
  });

  it("formats decimal hours", () => {
    expect(formatHours(1_190)).toBe("19,83 ώ");
    expect(formatHours(60)).toBe("1 ώ");
    expect(formatHours(90)).toBe("1,50 ώ");
    expect(formatHours(0)).toBe("0 ώ");
    expect(formatHours(60_000)).toBe("1.000 ώ");
  });

  it("refuses non-integer amounts", () => {
    expect(() => formatMoney(1.5)).toThrow(RangeError);
    expect(() => formatMinutes(Number.NaN)).toThrow(RangeError);
  });
});

describe("input parsers", () => {
  it("parses Greek money notation to cents", () => {
    expect(parseMoneyInput("1.200,00")).toBe(120_000);
    expect(parseMoneyInput("1200")).toBe(120_000);
    expect(parseMoneyInput("1.200")).toBe(120_000);
    expect(parseMoneyInput("992,5")).toBe(99_250);
    expect(parseMoneyInput(" 992,00 € ")).toBe(99_200);
    expect(parseMoneyInput("12.50")).toBe(1_250);
    expect(parseMoneyInput("0")).toBe(0);
  });

  it("refuses text, negative amounts and malformed numbers", () => {
    for (const bad of ["abc", "-5", "", "1,2,3", "1.20.0", "12,345", "1e3"]) expect(parseMoneyInput(bad)).toBeNull();
  });

  it("parses dd/mm/yyyy dates", () => {
    expect(parseDateInput("21/12/2026")).toBe("2026-12-21");
    expect(parseDateInput("1/2/2027")).toBe("2027-02-01");
    expect(parseDateInput("01.02.2027")).toBe("2027-02-01");
    expect(parseDateInput("32/13/2026")).toBeNull();
    expect(parseDateInput("31/02/2026")).toBeNull();
    expect(parseDateInput("2026-12-21")).toBeNull();
  });
});
