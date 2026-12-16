import { describe, expect, it } from "vitest";
import { isCanonicalFeedTarget, targetPath } from "./canonical.js";
import { newFeedToken } from "./token.js";

const T = "Qk3-Qk3_Qk3-Qk3_Qk3-Qk3_Qk3-Qk3_Qk3-Qk3_abc";

describe("targetPath", () => {
  it("drops the query, a fragment and the origin of an absolute target", () => {
    expect(targetPath("/ical/x/nomodesk.ics?x=1")).toBe("/ical/x/nomodesk.ics");
    expect(targetPath("/ical/x/nomodesk.ics#f?x")).toBe("/ical/x/nomodesk.ics");
    expect(targetPath("http://api.example.test/ical/x/nomodesk.ics?x=1")).toBe("/ical/x/nomodesk.ics");
    expect(targetPath("https://api.example.test:8443/ical/x/nomodesk.ics")).toBe("/ical/x/nomodesk.ics");
    expect(targetPath("/%69cal/x/nomodesk.ics")).toBe("/%69cal/x/nomodesk.ics");
  });
});

describe("isCanonicalFeedTarget", () => {
  it("accepts the canonical path of a token we issue, with or without a query, in origin or absolute form", () => {
    const token = newFeedToken();
    expect(isCanonicalFeedTarget(`/ical/${token}/nomodesk.ics`, token)).toBe(true);
    expect(isCanonicalFeedTarget(`/ical/${T}/nomodesk.ics?x=1`, T)).toBe(true);
    expect(isCanonicalFeedTarget(`http://api.example.test/ical/${T}/nomodesk.ics`, T)).toBe(true);
  });

  it("refuses every other spelling that a router would decode to the same route", () => {
    const refused = [
      `/%69cal/${T}/nomodesk.ics`,
      `/i%63al/${T}/nomodesk.ics`,
      `/ical/${T}/nomodesk%2Eics`,
      `/ical/${T}/nomodesk.%69cs`,
      `/ical/%51${T.slice(1)}/nomodesk.ics`,
      `/ical/${T}/nomodesk.ics/`,
      `/ical//${T}/nomodesk.ics`,
      `/ical/${T}//nomodesk.ics`,
      `//ical/${T}/nomodesk.ics`,
      `/ICAL/${T}/nomodesk.ics`,
      `/ical/${T}/Nomodesk.ics`,
      `/ical/${T}/nomodesk.ics;x=1`,
      `http://api.example.test/%69cal/${T}/nomodesk.ics`,
    ];
    for (const target of refused) expect(isCanonicalFeedTarget(target, T), target).toBe(false);
  });

  it("refuses a token parameter that does not match the raw segment or holds characters outside base64url", () => {
    expect(isCanonicalFeedTarget(`/ical/${T}/nomodesk.ics`, `${T}x`)).toBe(false);
    expect(isCanonicalFeedTarget(`/ical/${T};x=1/nomodesk.ics`, `${T};x=1`)).toBe(false);
    expect(isCanonicalFeedTarget("/ical/a%zz/nomodesk.ics", "a%zz")).toBe(false);
    expect(isCanonicalFeedTarget("/ical/ab%2Fcd/nomodesk.ics", "ab/cd")).toBe(false);
    expect(isCanonicalFeedTarget("/ical//nomodesk.ics", "")).toBe(false);
    expect(isCanonicalFeedTarget("/ical/a.b/nomodesk.ics", "a.b")).toBe(false);
  });
});
