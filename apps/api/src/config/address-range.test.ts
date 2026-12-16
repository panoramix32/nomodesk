import { describe, expect, it } from "vitest";
import { parseAddressRange, plainAddress } from "./address-range.js";

const ranges = (entry: string) => {
  const parsed = parseAddressRange(entry);
  return parsed.ok ? parsed.ranges : parsed.reason;
};

describe("parseAddressRange", () => {
  it("accepts addresses and ranges within the limits, IPv4-mapped forms as IPv4", () => {
    expect(ranges("172.31.250.10")).toEqual([{ address: "172.31.250.10", family: 4, prefix: 32 }]);
    expect(ranges("172.31.250.0/24")).toEqual([{ address: "172.31.250.0", family: 4, prefix: 24 }]);
    expect(ranges("10.0.0.0/8")).toEqual([{ address: "10.0.0.0", family: 4, prefix: 8 }]);
    expect(ranges("FD00:1::/64")).toEqual([{ address: "fd00:1::", family: 6, prefix: 64 }]);
    expect(ranges("2001:db8::/16")).toEqual([{ address: "2001:db8::", family: 6, prefix: 16 }]);
    expect(ranges("::ffff:172.31.250.0/120")).toEqual([{ address: "172.31.250.0", family: 4, prefix: 24 }]);
    expect(ranges("::ffff:172.31.250.1")).toEqual([{ address: "172.31.250.1", family: 4, prefix: 32 }]);
  });

  it("expands the named ranges, including fc00::/7 for uniquelocal", () => {
    const local = ranges("uniquelocal");
    expect(Array.isArray(local) && local.map((r) => `${r.address}/${r.prefix}`)).toEqual([
      "10.0.0.0/8",
      "172.16.0.0/12",
      "192.168.0.0/16",
      "fc00::/7",
    ]);
    expect(Array.isArray(ranges("loopback"))).toBe(true);
    expect(Array.isArray(ranges("linklocal"))).toBe(true);
  });

  it.each([
    ["0.0.0.0/0", "IPv4 /8"],
    ["0.0.0.0/00", "not an address"],
    ["10.0.0.0/7", "IPv4 /8"],
    ["::/0", "IPv4-mapped"],
    ["::/15", "IPv4-mapped"],
    ["fd00::/8", "IPv6 /16"],
    ["2000::/3", "IPv6 /16"],
    ["::ffff:0.0.0.0/96", "IPv4 /8 (IPv4-mapped)"],
    ["::ffff:0:0/96", "IPv4 /8 (IPv4-mapped)"],
    ["::ffff:10.0.0.0/103", "IPv4 /8 (IPv4-mapped)"],
    ["::ffff:0:0/64", "every IPv4-mapped"],
    ["::/80", "every IPv4-mapped"],
    ["10.0.0.0/33", "not an address"],
    ["fd00::/129", "not an address"],
    ["10.0.0.0/08", "not an address"],
    ["fe80::1%eth0", "not an address"],
    ["10.0.0.0/8/8", "not an address"],
    ["caddy", "not an address"],
    ["true", "not an address"],
  ])("refuses %s (%s) without repeating the entry", (entry, reason) => {
    const parsed = parseAddressRange(entry);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.reason).toContain(reason);
      expect(parsed.reason).not.toContain(entry);
    }
  });

  it("accepts the narrow IPv4-mapped /104 and an IPv6 /96 outside the mapped block", () => {
    expect(ranges("::ffff:10.0.0.0/104")).toEqual([{ address: "10.0.0.0", family: 4, prefix: 8 }]);
    expect(ranges("fd00::/96")).toEqual([{ address: "fd00::", family: 6, prefix: 96 }]);
  });
});

describe("plainAddress", () => {
  it("drops the zone and unmaps IPv4-mapped addresses", () => {
    expect(plainAddress("fe80::1%eth0")).toEqual({ address: "fe80::1", family: 6 });
    expect(plainAddress("::ffff:ac1f:fa01")).toEqual({ address: "172.31.250.1", family: 4 });
    expect(plainAddress("nope")).toBeNull();
  });
});
