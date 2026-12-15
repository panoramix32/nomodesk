import { describe, expect, it } from "vitest";
import { MAX_PARAM_LENGTH, OVERLONG_SEGMENT, reroutedUrl } from "./framework-errors.js";

describe("reroutedUrl", () => {
  it("takes every percent sign of a badly encoded path literally and keeps the query", () => {
    expect(reroutedUrl("FST_ERR_BAD_URL", "/ical/%E0%A4/nomodesk.ics")).toBe("/ical/%25E0%25A4/nomodesk.ics");
    expect(reroutedUrl("FST_ERR_BAD_URL", "/clients/a%ZZ?x=%41")).toBe("/clients/a%25ZZ?x=%41");
    expect(decodeURIComponent(reroutedUrl("FST_ERR_BAD_URL", "/ical/%E0%2F/nomodesk.ics") as string)).toBe("/ical/%E0%2F/nomodesk.ics");
  });

  it("replaces only the segments longer than the bound, measured decoded", () => {
    const long = "a".repeat(MAX_PARAM_LENGTH + 1);
    const atBound = "b".repeat(MAX_PARAM_LENGTH);
    expect(reroutedUrl("FST_ERR_MAX_PARAM_LENGTH", `/ical/${long}/nomodesk.ics?q=1`)).toBe(`/ical/${OVERLONG_SEGMENT}/nomodesk.ics?q=1`);
    expect(reroutedUrl("FST_ERR_MAX_PARAM_LENGTH", `/x/${atBound}/${long}`)).toBe(`/x/${atBound}/${OVERLONG_SEGMENT}`);
    const encodedShort = "%41".repeat(MAX_PARAM_LENGTH / 2);
    expect(reroutedUrl("FST_ERR_MAX_PARAM_LENGTH", `/x/${encodedShort}/${long}`)).toBe(`/x/${encodedShort}/${OVERLONG_SEGMENT}`);
  });

  it("does not reroute any other framework error", () => {
    expect(reroutedUrl("FST_ERR_ASYNC_CONSTRAINT", "/ical/x/nomodesk.ics")).toBeNull();
  });
});
