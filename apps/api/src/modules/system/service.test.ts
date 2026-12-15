// Unit tests of the business date: the Athens civil date of the business clock, around midnight in Athens.
import { describe, expect, it } from "vitest";
import { createClock } from "../../lib/clock.js";
import { businessDateAnswer } from "./service.js";

describe("businessDateAnswer", () => {
  it("answers the Athens date just before and just after midnight in Athens, not the UTC date", () => {
    // 23:59:59 in Athens (UTC+2 in December) is still 21:59:59 UTC on the same day.
    expect(businessDateAnswer(createClock("2026-12-14T23:59:59+02:00"))).toEqual({ businessDate: "2026-12-14" });
    // 00:00:01 in Athens is 22:00:01 UTC of the day before: the business date has already moved on.
    expect(businessDateAnswer(createClock("2026-12-15T00:00:01+02:00"))).toEqual({ businessDate: "2026-12-15" });
    expect(businessDateAnswer(createClock("2026-12-14T22:00:01Z"))).toEqual({ businessDate: "2026-12-15" });
  });

  it("follows summer time in Athens (UTC+3)", () => {
    expect(businessDateAnswer(createClock("2026-07-31T20:59:59Z"))).toEqual({ businessDate: "2026-07-31" });
    expect(businessDateAnswer(createClock("2026-07-31T21:00:00Z"))).toEqual({ businessDate: "2026-08-01" });
  });

  it("reads the clock once per answer", () => {
    let reads = 0;
    const answer = businessDateAnswer({
      today: () => {
        reads += 1;
        return "2031-01-02";
      },
    });
    expect(answer).toEqual({ businessDate: "2031-01-02" });
    expect(reads).toBe(1);
  });
});
