import { describe, expect, it } from "vitest";
import { AUTH_ABUSE_LIMITS, clientKey, createNonClientMatcher, plainAddress, resolveAuthLimits } from "./abuse.js";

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

describe("plainAddress", () => {
  it("drops the zone, lowercases and unmaps IPv4-mapped addresses", () => {
    expect(plainAddress("fe80::1%eth0")).toEqual({ address: "fe80::1", family: 6 });
    expect(plainAddress("2001:DB8::1")).toEqual({ address: "2001:db8::1", family: 6 });
    expect(plainAddress("::ffff:172.31.250.1")).toEqual({ address: "172.31.250.1", family: 4 });
    expect(plainAddress("::ffff:ac1f:fa01")).toEqual({ address: "172.31.250.1", family: 4 });
    expect(plainAddress("not-an-address")).toBeNull();
  });
});

describe("createNonClientMatcher", () => {
  const compose = createNonClientMatcher(["172.31.250.10", "172.31.250.0/24"]);

  it("matches the proxy address and every address of the compose subnet, also IPv4-mapped", () => {
    expect(compose("172.31.250.10")).toBe(true);
    expect(compose("172.31.250.1")).toBe(true);
    expect(compose("::ffff:172.31.250.1")).toBe(true);
    expect(compose("172.31.250.200")).toBe(true);
  });

  it("does not match internet clients, neighbouring ranges or garbage", () => {
    expect(compose("203.0.113.7")).toBe(false);
    expect(compose("172.31.251.1")).toBe(false);
    expect(compose("2001:db8::1")).toBe(false);
    expect(compose("unknown")).toBe(false);
  });

  it("matches nothing when no range is configured, so loopback counts as a client without a proxy", () => {
    const none = createNonClientMatcher([]);
    expect(none("127.0.0.1")).toBe(false);
    expect(none("172.31.250.1")).toBe(false);
  });

  it("expands named ranges and IPv6 ranges", () => {
    const named = createNonClientMatcher(["loopback", "fd00:1::/64"]);
    expect(named("127.0.0.1")).toBe(true);
    expect(named("::1")).toBe(true);
    expect(named("fd00:1::5")).toBe(true);
    expect(named("fd00:2::5")).toBe(false);
    expect(named("10.0.0.1")).toBe(false);
  });

  it("throws on an entry the config would have refused instead of skipping it", () => {
    expect(() => createNonClientMatcher(["::ffff:0:0/64"])).toThrow(TypeError);
    expect(() => createNonClientMatcher(["0.0.0.0/0"])).toThrow(TypeError);
  });

  it("reads an IPv4-mapped range as its IPv4 range", () => {
    const mapped = createNonClientMatcher(["::ffff:172.31.250.0/120"]);
    expect(mapped("172.31.250.9")).toBe(true);
    expect(mapped("172.31.249.9")).toBe(false);
  });
});
