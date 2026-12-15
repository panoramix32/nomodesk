import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { feedWindow, tokenLimitKey, unknownTokenLimitKey } from "./service.js";
import { feedUrl, hashFeedToken, newFeedToken, sameFeedHash } from "./token.js";

describe("feed token", () => {
  it("is 43 URL-safe characters (32 random bytes) and new every time", () => {
    const tokens = Array.from({ length: 50 }, () => newFeedToken());
    for (const token of tokens) {
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(Buffer.from(token, "base64url")).toHaveLength(32);
    }
    expect(new Set(tokens).size).toBe(tokens.length);
  });

  it("is stored as the lowercase hex SHA-256 of its UTF-8 bytes, also for a malformed value", () => {
    const token = "fake-test-token-not-a-secret";
    expect(hashFeedToken(token)).toBe(createHash("sha256").update(token, "utf8").digest("hex"));
    for (const value of ["", "x", "a".repeat(500), "ab/cd", "Προθεσμία"]) expect(hashFeedToken(value)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("compares two digests and refuses anything that is not one", () => {
    const a = hashFeedToken("fake-a");
    expect(sameFeedHash(a, hashFeedToken("fake-a"))).toBe(true);
    expect(sameFeedHash(a, hashFeedToken("fake-b"))).toBe(false);
    expect(sameFeedHash(a, a.toUpperCase())).toBe(false);
    expect(sameFeedHash(a, a.slice(0, 62))).toBe(false);
    expect(sameFeedHash("", "")).toBe(false);
  });

  it("is placed in PUBLIC_API_URL/ical/<token>/nomodesk.ics", () => {
    expect(feedUrl("https://api.example.test/", "fake_token-1")).toBe("https://api.example.test/ical/fake_token-1/nomodesk.ics");
    expect(feedUrl("https://api.example.test", "fake_token-1")).toBe("https://api.example.test/ical/fake_token-1/nomodesk.ics");
  });
});

describe("feed rules", () => {
  it("covers 30 days back to 365 days ahead of the business date", () => {
    expect(feedWindow("2026-12-14")).toEqual({ from: "2026-11-14", to: "2027-12-14" });
    // Counted in days, not months: 1 March 2028 minus 30 days crosses 29 February.
    expect(feedWindow("2028-03-01")).toEqual({ from: "2028-01-31", to: "2029-03-01" });
  });

  it("keys the per-token limit by the hash and never by the token", () => {
    const token = "fake-token-for-the-key-test";
    const key = tokenLimitKey(hashFeedToken(token));
    expect(key).not.toContain(token);
    expect(key).toContain(hashFeedToken(token));
    expect(unknownTokenLimitKey("198.51.100.20")).toBe("ical-unknown:198.51.100.20");
  });
});
