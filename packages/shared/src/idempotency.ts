// The Idempotency-Key contract (SPEC §4.2, §5.5, ADR-33): one-click time and entry create accept a key made by the
// client, one per intended write, so a request whose answer was lost is answered once when it is sent again.
import { z } from "zod";

/** The request header that carries the key. Every route without `idempotent: true` ignores it. */
export const IDEMPOTENCY_HEADER = "Idempotency-Key";

/** 16 to 64 characters of `A–Z a–z 0–9 - _` (a UUID fits); anything else answers 400 `idempotency.key-invalid`. */
export const IdempotencyKey = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/);
export type IdempotencyKey = z.infer<typeof IdempotencyKey>;

/** How long a stored answer is replayed, in hours on the database clock; an older key counts as absent. */
export const IDEMPOTENCY_TTL_HOURS = 24;

/** The one way the web makes a key: a new UUID for every intended write. The API client never makes one itself. */
export function newIdempotencyKey(): string {
  return globalThis.crypto.randomUUID();
}
