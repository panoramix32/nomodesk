// Address ranges of the proxy configuration (TRUST_PROXY, PROXY_NETWORK; SEC-12), parsed once and used both by the
// boot validation (env.ts) and by the auth module's non-client test (auth/abuse.ts), so an entry is either usable
// exactly as written or refused at boot; never skipped.
//
// Widest range accepted: IPv4 /8, IPv6 /16. /8 is the largest private IPv4 block (10/8, 127/8); anything wider
// reaches into public address space, i.e. real clients. /16 still holds every network one operator runs (a Docker
// IPv6 subnet is a /64, a provider allocation /29 to /48) and refuses ::/n mistakes. An IPv4-mapped range
// (::ffff:a.b.c.d/n) is the IPv4 range of n - 96 bits and gets the IPv4 rule; an IPv6 range wider than /96 that
// contains ::ffff:0:0/96 is refused, because Node's BlockList (and proxy-addr) apply it to every IPv4 client.
// The named ranges of proxy-addr (loopback, linklocal, uniquelocal) are fixed private blocks and accepted as such;
// "uniquelocal" is the way to name all of fc00::/7.
import { isIP } from "node:net";

export const MIN_IPV4_PREFIX = 8;
export const MIN_IPV6_PREFIX = 16;

/** proxy-addr's named ranges as CIDR ranges. */
export const NAMED_RANGES: Readonly<Record<string, readonly string[]>> = {
  loopback: ["127.0.0.0/8", "::1/128"],
  linklocal: ["169.254.0.0/16", "fe80::/10"],
  uniquelocal: ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "fc00::/7"],
};

/** The eight 16-bit groups of an IPv6 address (with an optional dotted IPv4 tail), or null when it is not one. */
export function ipv6Groups(address: string): number[] | null {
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

const isMapped = (groups: readonly number[]) => groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff;
const dotted = (groups: readonly number[]) => {
  const [hi = 0, lo = 0] = groups.slice(6);
  return `${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`;
};

/** An address without its zone and, when written IPv4-mapped (\`::ffff:a.b.c.d\`), as the IPv4 address; else null. */
export function plainAddress(ip: string): { address: string; family: 4 | 6 } | null {
  const address = (ip.split("%")[0] ?? ip).toLowerCase();
  const family = isIP(address);
  if (family === 4) return { address, family: 4 };
  if (family !== 6) return null;
  const groups = ipv6Groups(address);
  if (groups && isMapped(groups)) return { address: dotted(groups), family: 4 };
  return { address, family: 6 };
}

export interface AddressRange {
  address: string;
  family: 4 | 6;
  prefix: number;
}

export type ParsedRange = { ok: true; ranges: AddressRange[] } | { ok: false; reason: string };

/** The first \`bits\` bits of two group arrays are equal. */
function samePrefix(a: readonly number[], b: readonly number[], bits: number): boolean {
  for (let i = 0; i < 8 && bits > 0; i += 1, bits -= 16) {
    const mask = bits >= 16 ? 0xffff : (0xffff << (16 - bits)) & 0xffff;
    if (((a[i] ?? 0) & mask) !== ((b[i] ?? 0) & mask)) return false;
  }
  return true;
}

const MAPPED_BLOCK = [0, 0, 0, 0, 0, 0xffff, 0, 0];

/**
 * One entry of TRUST_PROXY / PROXY_NETWORK: an address, a CIDR range (canonical decimal prefix) or a named range.
 * The reason of a refusal never contains the entry, so config errors do not echo values.
 */
export function parseAddressRange(entry: string): ParsedRange {
  const named = NAMED_RANGES[entry];
  // The named blocks are fixed and private; fc00::/7 is wider than the IPv6 limit on purpose.
  if (named) return { ok: true, ranges: named.flatMap((r) => parseCidr(r, false) as AddressRange[]) };
  const parsed = parseCidr(entry, true);
  return Array.isArray(parsed) ? { ok: true, ranges: parsed } : { ok: false, reason: parsed };
}

/** The range(s) of one address or CIDR range, or the reason of the refusal; \`limits\` applies the widest prefixes. */
function parseCidr(entry: string, limits: boolean): AddressRange[] | string {
  const min4 = limits ? MIN_IPV4_PREFIX : 0;
  const min6 = limits ? MIN_IPV6_PREFIX : 0;
  const malformed = "is not an address, a CIDR range or a named range";
  const [address = "", bits, ...rest] = entry.split("/");
  if (rest.length > 0 || address.includes("%")) return malformed;
  if (bits !== undefined && !/^(?:0|[1-9][0-9]{0,2})$/.test(bits)) return malformed;
  const family = isIP(address);
  if (family === 4) {
    const prefix = bits === undefined ? 32 : Number(bits);
    if (prefix > 32) return malformed;
    if (prefix < min4) return `covers more than an IPv4 /${MIN_IPV4_PREFIX}`;
    return [{ address, family: 4, prefix }];
  }
  const groups = family === 6 ? ipv6Groups(address.toLowerCase()) : null;
  if (!groups) return malformed;
  const prefix = bits === undefined ? 128 : Number(bits);
  if (prefix > 128) return malformed;
  if (prefix >= 96 && isMapped(groups)) {
    const v4 = prefix - 96;
    if (v4 < min4) return `covers more than an IPv4 /${MIN_IPV4_PREFIX} (IPv4-mapped)`;
    return [{ address: dotted(groups), family: 4, prefix: v4 }];
  }
  if (limits && prefix < 96 && samePrefix(groups, MAPPED_BLOCK, prefix)) {
    return "covers every IPv4-mapped address, i.e. every IPv4 client";
  }
  if (prefix < min6) return `covers more than an IPv6 /${MIN_IPV6_PREFIX}`;
  return [{ address: address.toLowerCase(), family: 6, prefix }];
}
