// Unit tests of the auth module's pure parts: password policy and hashing, lifetimes, tokens, cookie and error helpers.
import { describe, expect, it } from "vitest";
import { normalizeEmail } from "./admin.js";
import { withoutCookie } from "./better-auth.js";
import { ABSOLUTE_LIFETIME_MS, absoluteCutoff, IDLE_TIMEOUT_SECONDS, isPastAbsoluteLifetime } from "./lifetime.js";
import { assertPasswordPolicy, hashPassword, passwordPolicyIssue, verifyPassword } from "./password.js";
import { authErrorCode } from "./routes.js";
import { authRequestHeaders, setCookieLines } from "./session.js";
import { hashIdentifier, newToken, resetPageUrl, storedResetIdentifier } from "./tokens.js";

// A fixture hash, not a secret: the Argon2id encoding (m=19456, t=2, p=1) of the test password below.
const FIXTURE_PASSWORD = "initial-password-test-value";
const FIXTURE_HASH = "$argon2id$v=19$m=19456,t=2,p=1$o/HC1OW2BxgpOktcbX6PkA$+KRX5tTIe9aM2cy1vA9A38MeUsrPPkdgZgvoNeaUSHM";

describe("password policy and Argon2id hashing", () => {
  it("accepts 12 to 128 characters", () => {
    expect(passwordPolicyIssue("x".repeat(11))).toBe("too_small");
    expect(passwordPolicyIssue("x".repeat(12))).toBeNull();
    expect(passwordPolicyIssue("x".repeat(128))).toBeNull();
    expect(passwordPolicyIssue("x".repeat(129))).toBe("too_big");
    expect(() => assertPasswordPolicy("short")).toThrow(expect.objectContaining({ status: 400, code: "validation.failed" }));
  });

  it("hashes as a standard Argon2id PHC string with the SPEC parameters and verifies it", async () => {
    const stored = await hashPassword("a-new-password-test");
    expect(stored.startsWith("$argon2id$v=19$m=19456,t=2,p=1$")).toBe(true);
    expect(await verifyPassword(stored, "a-new-password-test")).toBe(true);
    expect(await verifyPassword(stored, "a-new-password-tesT")).toBe(false);
  });

  it("verifies a precomputed Argon2id hash and refuses non-Argon2 values without throwing", async () => {
    expect(await verifyPassword(FIXTURE_HASH, FIXTURE_PASSWORD)).toBe(true);
    expect(await verifyPassword(FIXTURE_HASH, "wrong-password-test")).toBe(false);
    expect(await verifyPassword("scrypt:abc", FIXTURE_PASSWORD)).toBe(false);
    expect(await verifyPassword("$argon2id$garbage", FIXTURE_PASSWORD)).toBe(false);
  });
});

describe("session lifetimes", () => {
  const now = Date.parse("2026-12-14T09:00:00Z");

  it("the absolute lifetime is 7 days from creation, the idle timeout 12 hours", () => {
    expect(ABSOLUTE_LIFETIME_MS).toBe(7 * 24 * 3_600_000);
    expect(IDLE_TIMEOUT_SECONDS).toBe(12 * 3600);
    expect(isPastAbsoluteLifetime(new Date(now - ABSOLUTE_LIFETIME_MS), now)).toBe(false);
    expect(isPastAbsoluteLifetime(new Date(now - ABSOLUTE_LIFETIME_MS - 1), now)).toBe(true);
    expect(isPastAbsoluteLifetime(new Date(now - 6 * 24 * 3_600_000).toISOString(), now)).toBe(false);
    expect(isPastAbsoluteLifetime("not a date", now)).toBe(true);
    expect(absoluteCutoff(now).getTime()).toBe(now - ABSOLUTE_LIFETIME_MS);
  });
});

describe("reset and invitation tokens", () => {
  it("tokens are URL-safe and unique", () => {
    const a = newToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(newToken()).not.toBe(a);
  });

  it("identifiers are stored as unpadded base64url SHA-256 of `reset-password:<token>`", () => {
    // SHA-256 of the empty string, base64url without padding.
    expect(hashIdentifier("")).toBe("47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU");
    expect(storedResetIdentifier("abc")).toBe(hashIdentifier("reset-password:abc"));
    expect(storedResetIdentifier("abc")).not.toContain("abc");
  });

  it("links open the web reset page with the token as a query parameter", () => {
    expect(resetPageUrl("https://web.example.test", "t1")).toBe("https://web.example.test/reset-password?token=t1");
    expect(resetPageUrl("https://web.example.test/", "t1", { invite: true })).toBe(
      "https://web.example.test/reset-password?token=t1&invite=1",
    );
    expect(resetPageUrl("https://web.example.test/app", "a b")).toBe("https://web.example.test/app/reset-password?token=a+b");
  });
});

describe("helpers", () => {
  it("withoutCookie drops one cookie and keeps the others", () => {
    expect(withoutCookie("a=1; nomodesk.session_token=x.y; b=2", "nomodesk.session_token")).toBe("a=1; b=2");
    expect(withoutCookie("nomodesk.session_token=x", "nomodesk.session_token")).toBe("");
    expect(withoutCookie(null, "x")).toBe("");
  });

  it("authErrorCode maps Better Auth codes to stable problem codes", () => {
    expect(authErrorCode("INVALID_TOKEN", 400)).toBe("auth.invalid-token");
    expect(authErrorCode("INVALID_PASSWORD", 400)).toBe("auth.invalid-password");
    expect(authErrorCode(undefined, 401)).toBe("auth.unauthenticated");
    expect(authErrorCode("weird code", 400)).toBe("auth.failed");
  });

  it("normalizeEmail trims and lower-cases", () => {
    expect(normalizeEmail("  Maria@Office.Example.TEST ")).toBe("maria@office.example.test");
  });

  it("authRequestHeaders passes cookie, user agent and the resolved client IP only", () => {
    const headers = authRequestHeaders({
      headers: { cookie: "a=1", "user-agent": "UA", "x-forwarded-for": "6.6.6.6", authorization: "Bearer x" },
      ip: "203.0.113.7",
    } as never);
    expect(Object.fromEntries(headers.entries())).toEqual({
      cookie: "a=1",
      "user-agent": "UA",
      "x-forwarded-for": "203.0.113.7",
    });
  });

  it("setCookieLines splits Set-Cookie headers", () => {
    const headers = new Headers();
    headers.append("set-cookie", "a=1; Path=/");
    headers.append("set-cookie", "b=2; Path=/");
    expect(setCookieLines(headers)).toEqual(["a=1; Path=/", "b=2; Path=/"]);
    expect(setCookieLines(null)).toEqual([]);
  });
});
