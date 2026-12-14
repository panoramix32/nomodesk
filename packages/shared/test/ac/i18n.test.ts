// Wave 0 acceptance test of the el-GR formatters of @nomodesk/shared (SPEC 10).
import { describe, expect, it } from "vitest";
import { formatDate, formatHours, formatMinutes, formatMoney, formatTime, parseMoneyInput } from "@nomodesk/shared";

describe("AC-I18N-2: el-GR formatters", () => {
  it("AC-I18N-2: dates, times, money, durations and hours are written the Greek way and money input is parsed", () => {
    expect(formatDate("2026-12-14")).toBe("14/12/2026");
    expect(formatTime("14:05")).toBe("14:05");
    expect(formatMoney(123_450)).toBe("1.234,50 €");
    expect(formatMinutes(75)).toBe("1 ώ 15′");
    expect(formatHours(1_190)).toBe("19,83 ώ");
    expect(parseMoneyInput("1.200,00")).toBe(120_000);
  });
});
