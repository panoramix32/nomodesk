import { describe, expect, it } from "vitest";
import { AUTH_ABUSE_LIMITS, clientKey, resolveAuthLimits } from "./abuse.js";

describe("clientKey", () => {
  it("keeps an IPv4 address, also when it is written IPv4-mapped", () => {
    expect(clientKey("203.0.113.7")).toBe("v4:203.0.113.7");
    expect(clientKey("::ffff:203.0.113.7")).toBe("v4:203.0.113.7");
    expect(clientKey("::FFFF:cb00:7107")).toBe("v4:203.0.113.7");
  });

  it("counts IPv6 addresses of one /64 as one client and another /64 apart", () => {
    const a = clientKey("2001:db8:1:2::1");
    expect(a).toBe("v6:2001:db8:1:2::/64");
    expect(clientKey("2001:db8:1:2:ffff:ffff:ffff:fffe")).toBe(a);
    expect(clientKey("2001:0DB8:0001:0002:0:0:0:9")).toBe(a);
    expect(clientKey("2001:db8:1:2::1%eth0")).toBe(a);
    expect(clientKey("2001:db8:1:3::1")).not.toBe(a);
    expect(clientKey("::1")).toBe("v6:0:0:0:0::/64");
  });

  it("keeps anything that is not an address apart and as it is", () => {
    expect(clientKey("unknown")).toBe("other:unknown");
    expect(clientKey("")).toBe("other:");
  });
});

describe("resolveAuthLimits", () => {
  it("answers the defaults without an override", () => {
    expect(resolveAuthLimits(undefined)).toBe(AUTH_ABUSE_LIMITS);
    expect(AUTH_ABUSE_LIMITS.signInFailuresPerClient).toEqual({ max: 30, windowMs: 15 * 60_000 });
    expect(AUTH_ABUSE_LIMITS.resetRequestsPerClient).toEqual({ max: 10, windowMs: 60 * 60_000 });
    expect(AUTH_ABUSE_LIMITS.resetConfirmsPerClient).toEqual({ max: 20, windowMs: 60 * 60_000 });
    expect(AUTH_ABUSE_LIMITS.hashGate).toEqual({ concurrency: 4, queue: 32, maxWaitMs: 5_000, retryAfterSeconds: 5 });
  });

  it("merges a partial override entry by entry", () => {
    const limits = resolveAuthLimits({ signInFailuresPerClient: { max: 3 }, hashGate: { concurrency: 1 } });
    expect(limits.signInFailuresPerClient).toEqual({ max: 3, windowMs: 15 * 60_000 });
    expect(limits.hashGate).toEqual({ ...AUTH_ABUSE_LIMITS.hashGate, concurrency: 1 });
    expect(limits.resetRequestsPerClient).toEqual(AUTH_ABUSE_LIMITS.resetRequestsPerClient);
  });

  it("refuses an override that is not an object", () => {
    expect(() => resolveAuthLimits(3)).toThrow(TypeError);
    expect(() => resolveAuthLimits(null)).toThrow(TypeError);
  });
});
