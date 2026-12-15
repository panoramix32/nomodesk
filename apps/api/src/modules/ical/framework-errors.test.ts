import { describe, expect, it } from "vitest";
import {
  FEED_FALLBACK_URL, MAX_PARAM_LENGTH, normalisedUrl, OTHER_FALLBACK_URL, OVERLONG_SEGMENT, fallbackUrl,
} from "./framework-errors.js";

/** What the router needs of a URL: every path segment decodes and is within the parameter bound. */
function routable(url: string): boolean {
  const path = url.split(/[?#]/)[0] as string;
  if (!path.startsWith("/")) return false;
  return path.split("/").every((segment) => {
    try {
      return decodeURIComponent(segment).length <= MAX_PARAM_LENGTH && segment.length <= MAX_PARAM_LENGTH;
    } catch {
      return false;
    }
  });
}

describe("normalisedUrl", () => {
  it("takes the percent signs of an undecodable segment literally and keeps the query", () => {
    expect(normalisedUrl("/ical/%E0%A4/nomodesk.ics")).toBe("/ical/%25E0%25A4/nomodesk.ics");
    expect(normalisedUrl("/clients/a%ZZ?x=%41")).toBe("/clients/a%25ZZ?x=%41");
    expect(normalisedUrl("/ical/ab%2Fcd/nomodesk.ics")).toBe("/ical/ab%2Fcd/nomodesk.ics");
    expect(normalisedUrl("/ical/x/nomodesk.ics#%E0")).toBe("/ical/x/nomodesk.ics#%E0");
  });

  it("replaces a segment over the bound, also one that is over it only after escaping", () => {
    const long = "a".repeat(MAX_PARAM_LENGTH + 1);
    const atBound = "b".repeat(MAX_PARAM_LENGTH);
    expect(normalisedUrl(`/ical/${long}/nomodesk.ics?q=1`)).toBe(`/ical/${OVERLONG_SEGMENT}/nomodesk.ics?q=1`);
    expect(normalisedUrl(`/x/${atBound}/${long}`)).toBe(`/x/${atBound}/${OVERLONG_SEGMENT}`);
    expect(normalisedUrl(`/ical/%E0${"a".repeat(1100)}/nomodesk.ics`)).toBe(`/ical/${OVERLONG_SEGMENT}/nomodesk.ics`);
    expect(normalisedUrl(`/ical/${"%E0".repeat(400)}/nomodesk.ics`)).toBe(`/ical/${OVERLONG_SEGMENT}/nomodesk.ics`);
  });

  it("drops an origin and roots a target without a leading slash", () => {
    expect(normalisedUrl("http://api.example.test/ical/%E0/nomodesk.ics")).toBe("/ical/%25E0/nomodesk.ics");
    expect(normalisedUrl("*")).toBe(`/${OVERLONG_SEGMENT}`);
  });

  it("always yields a URL the router can take, over a fuzz set of encodings, lengths, slashes and queries", () => {
    const parts = ["%E0", "%ZZ", "%", "%2F", "%41", "a", "Ω", "%E0%A4", "/", "//"];
    const repeats = [1, 3, 400, 1100];
    let seed = 7;
    const next = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed;
    };
    for (let i = 0; i < 500; i += 1) {
      let segment = "";
      for (let j = 0; j < 1 + (next() % 4); j += 1) segment += (parts[next() % parts.length] as string).repeat(repeats[next() % repeats.length] as number);
      const query = ["", "?x=%E0", "#%ZZ", "?a=1&b=%"][next() % 4] as string;
      const url = normalisedUrl(`/ical/${segment}/nomodesk.ics${query}`);
      expect(routable(url), url.slice(0, 60)).toBe(true);
      expect(url.startsWith("/ical/")).toBe(true);
    }
  });
});

describe("fallbackUrl", () => {
  it("is the feed's miss under /ical/ and the not-found path elsewhere", () => {
    expect(fallbackUrl("/ical/x/y?z")).toBe(FEED_FALLBACK_URL);
    expect(fallbackUrl("/clients/x")).toBe(OTHER_FALLBACK_URL);
    expect(routable(FEED_FALLBACK_URL) && routable(OTHER_FALLBACK_URL)).toBe(true);
  });
});
