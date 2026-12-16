// Budgets of the unauthenticated auth routes beyond SPEC §5.1 (release security review, SEC-1). The per-email limits
// of §5.1 stop guessing one account; these stop one client from cycling emails or tokens, and the hash gate bounds
// the Argon2id work of everybody together:
//   - sign-in: 30 failed attempts per 15 minutes per client address, whatever the email (on top of 5 per email + IP);
//   - reset request (sends mail): 10 per hour per client address, whatever the email (on top of 3 per email + IP);
//   - reset confirm, which is also the invitation's set-password step: 20 per hour per client address;
//   - at most 4 password hashes run at once and 32 wait, each for at most 5 s; beyond that 429 at once.
// Code constants, like UPLOAD_LIMITS and MAIL_TIMEOUTS: every environment variable of the API must also be passed by
// docker/compose.prod.yml (AC-OPS-1), so moving these into the environment is an integration change. Tests pass
// smaller values through `buildApp({ authLimits })`.
// The client address is `request.ip`, which believes X-Forwarded-For only from TRUST_PROXY (wave 3). An IPv6 client
// counts by its /64, because one host is usually given a whole /64 and could otherwise rotate addresses freely.
// An address that is not an internet client gets no per-address budget (SEC-12): the proxy itself (TRUST_PROXY, i.e.
// no usable X-Forwarded-For) and the private network between proxy and api (PROXY_NETWORK, the compose subnet). With
// Docker's userland proxy every IPv6 client reaches Caddy from the bridge gateway, so a budget on that address would
// be shared by all of them and 30 wrong passwords would lock every IPv6 user out. Such requests keep the per-email
// limit (5 per email + IP, SPEC §5.1) and the hash gate.
import { BlockList, isIP } from "node:net";
import type { HashGateOptions } from "./hash-gate.js";

export interface LimitWindow {
  max: number;
  windowMs: number;
}

export interface AuthAbuseLimits {
  signInFailuresPerClient: LimitWindow;
  resetRequestsPerClient: LimitWindow;
  resetConfirmsPerClient: LimitWindow;
  hashGate: HashGateOptions;
}

export const AUTH_ABUSE_LIMITS: AuthAbuseLimits = {
  signInFailuresPerClient: { max: 30, windowMs: 15 * 60_000 },
  resetRequestsPerClient: { max: 10, windowMs: 60 * 60_000 },
  resetConfirmsPerClient: { max: 20, windowMs: 60 * 60_000 },
  hashGate: { concurrency: 4, queue: 32, maxWaitMs: 5_000, retryAfterSeconds: 5 },
};

/** The defaults with a test's partial override on top (each entry replaced or merged as a whole object). */
export function resolveAuthLimits(override: unknown): AuthAbuseLimits {
  if (override === undefined) return AUTH_ABUSE_LIMITS;
  if (typeof override !== "object" || override === null) throw new TypeError("authLimits must be an object");
  const o = override as Partial<AuthAbuseLimits>;
  return {
    signInFailuresPerClient: { ...AUTH_ABUSE_LIMITS.signInFailuresPerClient, ...o.signInFailuresPerClient },
    resetRequestsPerClient: { ...AUTH_ABUSE_LIMITS.resetRequestsPerClient, ...o.resetRequestsPerClient },
    resetConfirmsPerClient: { ...AUTH_ABUSE_LIMITS.resetConfirmsPerClient, ...o.resetConfirmsPerClient },
    hashGate: { ...AUTH_ABUSE_LIMITS.hashGate, ...o.hashGate },
  };
}

/** The eight 16-bit groups of an IPv6 address (with an optional dotted IPv4 tail), or null when it is not one. */
function ipv6Groups(address: string): number[] | null {
  const halves = address.split("::");
  if (halves.length > 2) return null;
  const parse = (part: string): number[] | null => {
    if (part === "") return [];
    const out: number[] = [];
    const pieces = part.split(":");
    for (const [i, piece] of pieces.entries()) {
      if (piece.includes(".")) {
        if (i !== pieces.length - 1 || isIP(piece) !== 4) return null;
        const [a, b, c, d] = piece.split(".").map(Number) as [number, number, number, number];
        out.push((a << 8) | b, (c << 8) | d);
      } else {
        if (!/^[0-9a-f]{1,4}$/i.test(piece)) return null;
        out.push(parseInt(piece, 16));
      }
    }
    return out;
  };
  const head = parse(halves[0] ?? "");
  const tail = halves.length === 2 ? parse(halves[1] ?? "") : [];
  if (!head || !tail) return null;
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  return [...head, ...Array<number>(halves.length === 2 ? missing : 0).fill(0), ...tail];
}

/**
 * The counter key of a client address: an IPv4 address as it is (also when written IPv4-mapped, `::ffff:a.b.c.d`),
 * an IPv6 address by its /64 prefix, anything else as it is.
 */
export function clientKey(ip: string): string {
  const address = ip.split("%")[0] ?? ip;
  const family = isIP(address);
  if (family === 4) return `v4:${address}`;
  if (family !== 6) return `other:${ip}`;
  const groups = ipv6Groups(address.toLowerCase());
  if (!groups) return `other:${ip}`;
  const mapped = groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff;
  if (mapped) {
    const [hi = 0, lo = 0] = groups.slice(6);
    return `v4:${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`;
  }
  return `v6:${groups
    .slice(0, 4)
    .map((g) => g.toString(16))
    .join(":")}::/64`;
}

/** proxy-addr's named ranges (accepted in TRUST_PROXY and PROXY_NETWORK) as CIDR ranges. */
const NAMED_RANGES: Record<string, string[]> = {
  loopback: ["127.0.0.0/8", "::1/128"],
  linklocal: ["169.254.0.0/16", "fe80::/10"],
  uniquelocal: ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "fc00::/7"],
};

/** An address without its zone and, when written IPv4-mapped (`::ffff:a.b.c.d`), as the IPv4 address; else null. */
export function plainAddress(ip: string): { address: string; family: 4 | 6 } | null {
  const address = (ip.split("%")[0] ?? ip).toLowerCase();
  const family = isIP(address);
  if (family === 4) return { address, family: 4 };
  if (family !== 6) return null;
  const groups = ipv6Groups(address);
  if (groups && groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) {
    const [hi = 0, lo = 0] = groups.slice(6);
    return { address: `${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`, family: 4 };
  }
  return { address, family: 6 };
}

/**
 * A test for "this resolved address is not an internet client": true for an address inside one of `ranges`
 * (addresses, CIDR ranges or proxy-addr's named ranges, as validated by the config). An empty list matches nothing.
 */
export function createNonClientMatcher(ranges: readonly string[]): (ip: string) => boolean {
  const list = new BlockList();
  let rules = 0;
  for (const entry of ranges.flatMap((r) => NAMED_RANGES[r] ?? [r])) {
    const [raw = "", bits] = entry.split("/");
    const plain = plainAddress(raw);
    if (!plain) continue;
    const type = plain.family === 4 ? "ipv4" : "ipv6";
    // An IPv4-mapped range (::ffff:a.b.c.d/n with n >= 96) is the IPv4 range of n - 96 bits.
    const prefix = bits === undefined ? undefined : Number(bits) - (plain.family === 4 && isIP(raw) === 6 ? 96 : 0);
    if (prefix === undefined) list.addAddress(plain.address, type);
    else if (prefix >= 0) list.addSubnet(plain.address, prefix, type);
    else continue;
    rules += 1;
  }
  if (rules === 0) return () => false;
  return (ip) => {
    const plain = plainAddress(ip);
    return plain !== null && list.check(plain.address, plain.family === 4 ? "ipv4" : "ipv6");
  };
}
