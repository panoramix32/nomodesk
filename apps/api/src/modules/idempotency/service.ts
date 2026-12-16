// A repeated request is answered once (SPEC §4.2, ADR-33). Framework-free: the key's format, the hash of a request and
// the claim, write, fill sequence inside the caller's transaction. The Fastify side (reading the header, sending a
// stored answer) is http.ts; the SQL is repo.ts.
//
// Order inside the transaction (card note c):
//   1. the claim, `insert … on conflict do nothing` of the key with the request's hash and the three answer columns
//      null: the first statement, so the first lock, of the transaction. A second request under the same key waits on
//      the unique index until the first has ended, holding nothing another request needs;
//   2. the write and its audit rows (the route's own code, which takes matter → chain → step locks as before);
//   3. one UPDATE that fills response_status, response_body and event_id of the claimed row, before COMMIT.
// Everything commits together or not at all; nothing is written after COMMIT. A write that throws rolls the claim
// back with it, so a refused request stores nothing and the same key may be sent again. The deferred constraint
// trigger `idempotency_keys_complete` (migration 0002) is the database's guarantee that no committed row lacks its
// answer; its error (23514 at COMMIT) is never caught here.
//
// If the claim inserted nothing, the row is read: within 24 hours (database clock) the same hash is a replay (the
// stored status and body, no write, no audit row) and another hash is 409 `idempotency.key-reused`. An older row
// counts as absent and is taken over by exactly one request through one conditional UPDATE (repo.takeOver); a request
// that loses that race reads the row again. A row that vanished between the claim and the read (the hourly cleanup,
// or the cascade from its deleted entry) means the key is unknown again: the claim is retried.
//
// Nothing here logs: a key, a hash or a stored body (which may hold the note of an entry) never reaches a log line.
import { createHash } from "node:crypto";
import { IdempotencyKey, PROBLEM_CODES, routes } from "@nomodesk/shared";
import { z } from "zod";
import { problem } from "../../lib/problem.js";
import { idempotencyRepo } from "./repo.js";

type RouteTable = typeof routes;

/** The route keys whose contract entry carries `idempotent: true` (actionQuickTime and eventCreate). */
export type IdempotentRouteKey = {
  [K in keyof RouteTable]: RouteTable[K] extends { readonly idempotent: true } ? K : never;
}[keyof RouteTable];

/** Whose key it is: a key belongs to the signed-in person and to the route (SPEC §4.2 "Scope"). */
export interface IdempotencyScope {
  practiceId: string;
  personId: string;
  routeKey: IdempotentRouteKey;
  key: string;
}

/** A key of a request together with the hash of that request. */
export interface IdempotencyClaim {
  scope: IdempotencyScope;
  requestHash: string;
}

/** The stored row as the read after a failed claim sees it. */
export interface StoredKey {
  id: string;
  requestHash: string;
  responseStatus: number | null;
  responseBody: unknown;
  /** `created_at` is older than the retention on the database clock. */
  expired: boolean;
}

/** The 2xx answer of a write, as it will be stored: status, JSON body (already encoded) and the entry it wrote. */
export interface StoredAnswer {
  status: number;
  body: unknown;
  eventId: string;
}

/** What the route sends: the answer of this request's own write, or the stored answer of the first one. */
export interface IdempotentOutcome {
  replayed: boolean;
  status: number;
  /** The body as stored (read back from the table), sent as it is, never validated again. */
  body: unknown;
}

/** The four statements on the table, behind an interface so the sequence can be tested without a database. */
export interface IdempotencyStore<C> {
  /** Inserts the key with a null answer; its id, or null when the key exists (after waiting for its transaction). */
  claim(tx: C, scope: IdempotencyScope, requestHash: string): Promise<string | null>;
  find(tx: C, scope: IdempotencyScope): Promise<StoredKey | null>;
  /** Takes an expired row over for a new request; false when it is no longer expired (or gone). */
  takeOver(tx: C, scope: IdempotencyScope, id: string, requestHash: string): Promise<boolean>;
  /** Fills the answer of the claimed row; returns the body as stored. */
  fill(tx: C, scope: IdempotencyScope, id: string, answer: StoredAnswer): Promise<unknown>;
}

/** Rounds of claim and read before giving up; each extra round needs a row that vanished or changed hands meanwhile. */
export const MAX_CLAIM_ROUNDS = 4;

/**
 * The value of the Idempotency-Key header: null when absent; the key when it has the format of the contract; otherwise
 * 400 `idempotency.key-invalid` (also for a header sent twice, which arrives as a list or joined with ", "). Thrown as
 * an AppError on purpose: a zod header schema would answer the generic `validation` code.
 */
export function parseIdempotencyKey(header: string | string[] | undefined): string | null {
  if (header === undefined) return null;
  if (typeof header !== "string" || !IdempotencyKey.safeParse(header).success) {
    throw problem(400, PROBLEM_CODES.idempotencyKeyInvalid);
  }
  return header;
}

/** JSON with the keys of every object sorted (arrays keep their order; undefined members are left out, as in JSON). */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    const text = JSON.stringify(value);
    return text === undefined ? "null" : text;
  }
  if (value instanceof Date) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => (item === undefined ? "null" : canonicalJson(item))).join(",")}]`;
  const members = Object.keys(value)
    .filter((key) => (value as Record<string, unknown>)[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`);
  return `{${members.join(",")}}`;
}

/** SHA-256 hex of the route key, the path parameters and the validated body, serialised with sorted keys. */
export function requestHash(routeKey: IdempotentRouteKey, params: unknown, body: unknown): string {
  return createHash("sha256").update(canonicalJson({ routeKey, params, body }), "utf8").digest("hex");
}

/** The answer of a write as the route's serialiser would send it (`z.encode` with the response schema), to be stored. */
export function answerOf(routeKey: IdempotentRouteKey, value: unknown, eventId: string): StoredAnswer {
  const route = routes[routeKey];
  return { status: route.status, body: z.encode(route.response as z.ZodType, value as never), eventId };
}

/**
 * Runs `write` under the key of `claim` inside the caller's transaction `tx`, or answers the stored status and body.
 * Must be the first thing the transaction does (the claim is its first lock). `write` runs at most once per call.
 * `store` is the SQL of repo.ts; tests pass an in-memory one.
 */
export async function withIdempotency<C>(
  tx: C,
  claim: IdempotencyClaim,
  write: () => Promise<StoredAnswer>,
  store: IdempotencyStore<C> = idempotencyRepo as unknown as IdempotencyStore<C>,
): Promise<IdempotentOutcome> {
  const { scope, requestHash: hash } = claim;
  const run = async (id: string): Promise<IdempotentOutcome> => {
    const answer = await write();
    if (answer.status < 200 || answer.status > 299) throw new Error("only a 2xx answer is stored under a key");
    const body = await store.fill(tx, scope, id, answer);
    return { replayed: false, status: answer.status, body };
  };

  for (let round = 0; round < MAX_CLAIM_ROUNDS; round += 1) {
    const claimed = await store.claim(tx, scope, hash);
    if (claimed !== null) return run(claimed);

    const row = await store.find(tx, scope);
    // Gone since the claim: deleted by the cleanup or with its entry. The key is unknown again.
    if (row === null) continue;
    if (row.expired) {
      if (await store.takeOver(tx, scope, row.id, hash)) return run(row.id);
      // Another request took the key over a moment earlier and committed: read it again.
      continue;
    }
    if (row.requestHash !== hash) throw problem(409, PROBLEM_CODES.idempotencyKeyReused);
    if (row.responseStatus === null || row.responseBody === null || row.responseBody === undefined) {
      // Cannot happen after a COMMIT (the deferred trigger); never answered as a replay if it did.
      throw new Error("a committed idempotency key row has no stored answer");
    }
    return { replayed: true, status: row.responseStatus, body: row.responseBody };
  }
  throw new Error("the idempotency key could not be claimed or read");
}
