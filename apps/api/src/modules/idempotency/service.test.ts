// The framework-free part of the Idempotency-Key: the header's format, the request hash and the claim, write, fill
// sequence against an in-memory store that behaves like the table (one row per scope, a 24-hour expiry flag).
import { PROBLEM_CODES, routes } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import { idempotentRouteKeys } from "../../db/schema/idempotency.js";
import { isAppError } from "../../lib/problem.js";
import { IDEMPOTENCY_CLEANUP_JOB } from "./routes.js";
import {
  answerOf,
  canonicalJson,
  MAX_CLAIM_ROUNDS,
  parseIdempotencyKey,
  requestHash,
  withIdempotency,
  type IdempotencyClaim,
  type IdempotencyScope,
  type IdempotencyStore,
  type StoredAnswer,
  type StoredKey,
} from "./service.js";

const KEY = "k".repeat(16);
const scope: IdempotencyScope = { practiceId: "p1", personId: "u1", routeKey: "actionQuickTime", key: KEY };
const claimOf = (hash: string): IdempotencyClaim => ({ scope, requestHash: hash });
const answer = (minutes: number): StoredAnswer => ({ status: 200, body: { minutes }, eventId: "e1" });

interface Row {
  id: string;
  requestHash: string;
  responseStatus: number | null;
  responseBody: unknown;
  eventId: string | null;
  expired: boolean;
}

/** One row per key (the fake serves one scope); hooks let a test change the row between two statements. */
class MemoryStore implements IdempotencyStore<"tx"> {
  row: Row | null = null;
  calls: string[] = [];
  nextId = 1;
  beforeFind: (() => void) | null = null;
  beforeTakeOver: (() => void) | null = null;

  async claim(_tx: "tx", _scope: IdempotencyScope, requestHash: string) {
    this.calls.push("claim");
    if (this.row) return null;
    const id = `row-${this.nextId++}`;
    this.row = { id, requestHash, responseStatus: null, responseBody: null, eventId: null, expired: false };
    return id;
  }

  async find(): Promise<StoredKey | null> {
    this.calls.push("find");
    this.beforeFind?.();
    this.beforeFind = null;
    const row = this.row;
    return row ? { id: row.id, requestHash: row.requestHash, responseStatus: row.responseStatus, responseBody: row.responseBody, expired: row.expired } : null;
  }

  async takeOver(_tx: "tx", _scope: IdempotencyScope, id: string, requestHash: string) {
    this.calls.push("takeOver");
    this.beforeTakeOver?.();
    this.beforeTakeOver = null;
    if (!this.row || this.row.id !== id || !this.row.expired) return false;
    this.row = { id, requestHash, responseStatus: null, responseBody: null, eventId: null, expired: false };
    return true;
  }

  async fill(_tx: "tx", _scope: IdempotencyScope, id: string, stored: StoredAnswer) {
    this.calls.push("fill");
    if (!this.row || this.row.id !== id) throw new Error("no claimed row");
    this.row = { ...this.row, responseStatus: stored.status, responseBody: stored.body, eventId: stored.eventId };
    return this.row.responseBody;
  }

  /** A complete row as a committed first request leaves it. */
  committed(hash: string, body: unknown, expired = false): void {
    this.row = { id: `row-${this.nextId++}`, requestHash: hash, responseStatus: 200, responseBody: body, eventId: "e0", expired };
  }
}

/** A write that counts its runs. */
function counter(result: StoredAnswer = answer(15)) {
  const state = { runs: 0 };
  const write = async () => {
    state.runs += 1;
    return result;
  };
  return { state, write };
}

const codeOf = (error: unknown) => (isAppError(error) ? `${error.status} ${error.code}` : String(error));

describe("the Idempotency-Key header", () => {
  it("is absent, valid at 16 and 64 characters of A-Z a-z 0-9 - _, or refused with idempotency.key-invalid", () => {
    expect(parseIdempotencyKey(undefined)).toBeNull();
    expect(parseIdempotencyKey("a".repeat(16))).toBe("a".repeat(16));
    expect(parseIdempotencyKey(`${"A-z_9".repeat(12)}abcd`)).toHaveLength(64);
    expect(parseIdempotencyKey("3f2504e0-4f89-41d3-9a0c-0305e82c3301")).toBe("3f2504e0-4f89-41d3-9a0c-0305e82c3301");
    const refused = ["", "a".repeat(15), "a".repeat(65), "abcdefgh ijklmnop", "abcdefghijklmnop!", "αβγδεζηθικλμνξοπ"];
    for (const value of refused) {
      let thrown: unknown;
      try {
        parseIdempotencyKey(value);
      } catch (error) {
        thrown = error;
      }
      expect(codeOf(thrown), JSON.stringify(value)).toBe(`400 ${PROBLEM_CODES.idempotencyKeyInvalid}`);
    }
  });

  it("refuses a header sent twice, as a list or joined with a comma", () => {
    expect(() => parseIdempotencyKey(["a".repeat(16), "b".repeat(16)])).toThrow(PROBLEM_CODES.idempotencyKeyInvalid);
    expect(() => parseIdempotencyKey(`${"a".repeat(16)}, ${"b".repeat(16)}`)).toThrow(PROBLEM_CODES.idempotencyKeyInvalid);
  });
});

describe("the request hash", () => {
  it("serialises objects with sorted keys at every depth and keeps the order of arrays", () => {
    expect(canonicalJson({ b: 1, a: { d: [2, 1], c: null } })).toBe('{"a":{"c":null,"d":[2,1]},"b":1}');
    expect(canonicalJson({ a: undefined, b: "x" })).toBe('{"b":"x"}');
    expect(canonicalJson([undefined, "é"])).toBe('[null,"é"]');
    expect(canonicalJson(undefined)).toBe("null");
  });

  it("is SHA-256 hex, the same for the same request in any key order, and differs by route, parameters or body", () => {
    const base = requestHash("actionQuickTime", { actionId: "s1" }, { minutes: 15 });
    expect(base).toMatch(/^[0-9a-f]{64}$/);
    expect(requestHash("actionQuickTime", { actionId: "s1" }, { minutes: 15 })).toBe(base);
    const entry = { occurredOn: "2026-12-14", kind: "call", note: "x" };
    const reordered = { note: "x", kind: "call", occurredOn: "2026-12-14" };
    expect(requestHash("eventCreate", { matterId: "m" }, entry)).toBe(requestHash("eventCreate", { matterId: "m" }, reordered));
    expect(requestHash("actionQuickTime", { actionId: "s1" }, { minutes: 30 })).not.toBe(base);
    expect(requestHash("actionQuickTime", { actionId: "s2" }, { minutes: 15 })).not.toBe(base);
    expect(requestHash("eventCreate", { actionId: "s1" }, { minutes: 15 })).not.toBe(base);
  });
});

describe("the idempotent routes", () => {
  it("are the two contract routes marked idempotent, and the table accepts exactly their keys", () => {
    const marked = Object.entries(routes)
      .filter(([, def]) => (def as { idempotent?: true }).idempotent === true)
      .map(([key]) => key)
      .sort();
    expect(marked).toEqual([...idempotentRouteKeys].sort());
  });

  it("store the answer as the response serialiser sends it, with the route's status", () => {
    const body = {
      eventId: "00000000-0000-4000-8000-000000000001",
      actionId: "00000000-0000-4000-8000-000000000002",
      matterId: "00000000-0000-4000-8000-000000000003",
      matterCode: "Φ-2026/041",
      occurredOn: "2026-12-14",
      minutes: 15,
      myMinutesToday: 15,
      officeMinutesToday: 45,
    };
    expect(answerOf("actionQuickTime", { ...body, extra: "dropped" }, body.eventId)).toEqual({ status: 200, body, eventId: body.eventId });
    expect(() => answerOf("actionQuickTime", { ...body, minutes: -1 }, body.eventId)).toThrow();
  });

  it("clean up hourly at minute 40", () => {
    expect(IDEMPOTENCY_CLEANUP_JOB).toEqual({ name: "idempotency.cleanup", cron: "40 * * * *" });
  });
});

describe("withIdempotency", () => {
  it("claims first, runs the write once and fills the answer before returning", async () => {
    const store = new MemoryStore();
    const { state, write } = counter();
    const outcome = await withIdempotency("tx", claimOf("h1"), write, store);
    expect(outcome).toEqual({ replayed: false, status: 200, body: { minutes: 15 } });
    expect(state.runs).toBe(1);
    expect(store.calls).toEqual(["claim", "fill"]);
    expect(store.row).toMatchObject({ requestHash: "h1", responseStatus: 200, eventId: "e1" });
  });

  it("answers the same request under a stored key with the stored status and body and does not write", async () => {
    const store = new MemoryStore();
    store.committed("h1", { minutes: 15, stored: true });
    const { state, write } = counter(answer(30));
    const outcome = await withIdempotency("tx", claimOf("h1"), write, store);
    expect(outcome).toEqual({ replayed: true, status: 200, body: { minutes: 15, stored: true } });
    expect(state.runs).toBe(0);
    expect(store.calls).toEqual(["claim", "find"]);
  });

  it("refuses another request under a stored key with idempotency.key-reused and does not write", async () => {
    const store = new MemoryStore();
    store.committed("h1", { minutes: 15 });
    const { state, write } = counter();
    await expect(withIdempotency("tx", claimOf("h2"), write, store)).rejects.toThrow(PROBLEM_CODES.idempotencyKeyReused);
    expect(state.runs).toBe(0);
  });

  it("takes an expired row over and runs as new, also for another request", async () => {
    const store = new MemoryStore();
    store.committed("h-old", { minutes: 15 }, true);
    const { state, write } = counter(answer(30));
    const outcome = await withIdempotency("tx", claimOf("h-new"), write, store);
    expect(outcome).toEqual({ replayed: false, status: 200, body: { minutes: 30 } });
    expect(state.runs).toBe(1);
    expect(store.calls).toEqual(["claim", "find", "takeOver", "fill"]);
    expect(store.row).toMatchObject({ requestHash: "h-new", expired: false });
  });

  it("reads the row again when another request took the expired key over first, and replays its answer", async () => {
    const store = new MemoryStore();
    store.committed("h1", { minutes: 15 }, true);
    store.beforeTakeOver = () => store.committed("h1", { minutes: 30, winner: true });
    const { state, write } = counter();
    const outcome = await withIdempotency("tx", claimOf("h1"), write, store);
    expect(outcome).toEqual({ replayed: true, status: 200, body: { minutes: 30, winner: true } });
    expect(state.runs).toBe(0);
    expect(store.calls).toEqual(["claim", "find", "takeOver", "claim", "find"]);
  });

  it("claims again when the row vanished between the claim and the read (cleanup, or its entry deleted)", async () => {
    const store = new MemoryStore();
    store.committed("h1", { minutes: 15 });
    store.beforeFind = () => {
      store.row = null;
    };
    const { state, write } = counter();
    const outcome = await withIdempotency("tx", claimOf("h1"), write, store);
    expect(outcome.replayed).toBe(false);
    expect(state.runs).toBe(1);
    expect(store.calls).toEqual(["claim", "find", "claim", "fill"]);
  });

  it("stores nothing when the write throws: the error passes through unchanged and fill never runs", async () => {
    const store = new MemoryStore();
    const refusal = new Error("action.done");
    await expect(
      withIdempotency("tx", claimOf("h1"), async () => Promise.reject(refusal), store),
    ).rejects.toBe(refusal);
    expect(store.calls).toEqual(["claim"]);
  });

  it("never stores an answer that is not 2xx", async () => {
    const store = new MemoryStore();
    await expect(withIdempotency("tx", claimOf("h1"), async () => ({ status: 409, body: {}, eventId: "e" }), store)).rejects.toThrow(/2xx/);
    expect(store.calls).toEqual(["claim"]);
  });

  it("never replays a row without an answer", async () => {
    const store = new MemoryStore();
    store.row = { id: "r", requestHash: "h1", responseStatus: null, responseBody: null, eventId: null, expired: false };
    await expect(withIdempotency("tx", claimOf("h1"), counter().write, store)).rejects.toThrow(/no stored answer/);
  });

  it("gives up after a bounded number of rounds instead of looping", async () => {
    const store = new MemoryStore();
    store.committed("h1", {}, true);
    store.takeOver = async () => {
      store.calls.push("takeOver");
      return false;
    };
    await expect(withIdempotency("tx", claimOf("h1"), counter().write, store)).rejects.toThrow(/could not be claimed/);
    expect(store.calls.filter((call) => call === "claim")).toHaveLength(MAX_CLAIM_ROUNDS);
  });
});
