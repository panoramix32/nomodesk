import { Readable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { isAppError } from "../../lib/problem.js";
import { collectLimited } from "./receive.js";
import { canDeleteAttachment, removeObjects, storageProblem, type OrphanReport } from "./service.js";
import { StorageError, type ObjectStore } from "./storage/types.js";
import { UPLOAD_LIMITS, UploadGate } from "./upload-gate.js";

/** A file stream as @fastify/multipart hands it over: chunks, then `truncated` once the parser hit the limit. */
function partOf(chunks: Buffer[], truncatedAfter: number | null = null) {
  let sent = 0;
  const file = new Readable({
    read() {
      const next = chunks[sent];
      sent += 1;
      if (truncatedAfter !== null && sent > truncatedAfter) (file as Readable & { truncated: boolean }).truncated = true;
      this.push(next ?? null);
    },
  }) as Readable & { truncated: boolean };
  file.truncated = false;
  return { file } as unknown as Parameters<typeof collectLimited>[0];
}

describe("collectLimited", () => {
  it("returns the bytes of a file up to the limit", async () => {
    const bytes = await collectLimited(partOf([Buffer.from("abc"), Buffer.from("def")]), 6);
    expect(bytes.toString()).toBe("abcdef");
  });

  it("answers 413 upload.too-large once the parser reports the limit, keeping nothing", async () => {
    const error = await collectLimited(partOf([Buffer.alloc(4), Buffer.alloc(4), Buffer.alloc(4)], 2), 8).catch((e: unknown) => e);
    expect(isAppError(error)).toBe(true);
    expect(error).toMatchObject({ status: 413, code: "upload.too-large" });
  });

  it("answers 413 when more bytes arrive than the limit even without the parser's flag", async () => {
    const error = await collectLimited(partOf([Buffer.alloc(5), Buffer.alloc(5)]), 9).catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 413, code: "upload.too-large" });
  });
});

describe("delete rules", () => {
  const row = { uploadedBy: "np", eventCreatedBy: "tl" };
  it("let an admin, the uploader and the event's creator delete, and nobody else", () => {
    expect(canDeleteAttachment({ personId: "mt", isAdmin: true }, row)).toBe(true);
    expect(canDeleteAttachment({ personId: "np", isAdmin: false }, row)).toBe(true);
    expect(canDeleteAttachment({ personId: "tl", isAdmin: false }, row)).toBe(true);
    expect(canDeleteAttachment({ personId: "es", isAdmin: false }, row)).toBe(false);
  });
});

describe("removeObjects", () => {
  it("removes every object and reports a failed one by id and code only, without throwing", async () => {
    const removed: string[] = [];
    const store: ObjectStore = {
      put: async () => {},
      get: async () => Readable.from([]),
      status: async () => "ok",
      delete: async (key) => {
        if (key === "k2") throw Object.assign(new Error("disk full at /srv/p/k2 (Γνωμοδότηση.pdf)"), { code: "ENOSPC" });
        removed.push(key);
      },
    };
    const reports: OrphanReport[] = [];
    await removeObjects(store, [{ id: "a1", storageKey: "k1" }, { id: "a2", storageKey: "k2" }, { id: "a3", storageKey: "k3" }], (r) => reports.push(r))();
    expect(removed).toEqual(["k1", "k3"]);
    expect(reports).toEqual([{ attachmentId: "a2", reason: "delete-failed", errorCode: "ENOSPC" }]);
    expect(JSON.stringify(reports)).not.toMatch(/k2|srv|Γνωμοδότηση/);
  });
});

describe("storageProblem", () => {
  it("answers 503 storage.unavailable for off and provider failures, 404 for a missing object", () => {
    expect(storageProblem(new StorageError("off"))).toMatchObject({ status: 503, code: "storage.unavailable" });
    expect(storageProblem(new StorageError("unavailable", "InternalError"))).toMatchObject({ status: 503, code: "storage.unavailable" });
    expect(storageProblem(new StorageError("invalid-key"))).toMatchObject({ status: 503, code: "storage.unavailable" });
    expect(storageProblem(new StorageError("not-found"))).toMatchObject({ status: 404, code: "not-found" });
  });
});

describe("UploadGate", () => {
  it("admits the active uploads of a practice, queues the next in arrival order and refuses beyond the waiting room", async () => {
    const gate = new UploadGate({ active: 2, waiting: 2 });
    const first = await gate.acquire("p1");
    const second = await gate.acquire("p1");
    const order: string[] = [];
    const third = gate.acquire("p1").then((slot) => (order.push("third"), slot));
    const fourth = gate.acquire("p1").then((slot) => (order.push("fourth"), slot));
    expect(gate.stats("p1")).toMatchObject({ active: 2, waiting: 2 });
    await expect(gate.acquire("p1")).rejects.toMatchObject({ status: 429, code: "rate-limited", extra: { retryAfter: 5 } });
    const other = await gate.acquire("p2");
    first.release();
    second.release();
    const [slot3, slot4] = await Promise.all([third, fourth]);
    expect(order).toEqual(["third", "fourth"]);
    slot3.release();
    slot4.release();
    other.release();
    expect(gate.stats()).toEqual({ active: 0, waiting: 0, admitted: 5, expired: 0 });
  });

  it("releases a slot once however often release is called", async () => {
    const gate = new UploadGate({ active: 1, waiting: 1 });
    const first = await gate.acquire("p");
    const next = gate.acquire("p");
    first.release();
    first.release();
    first.release();
    const second = await next;
    expect(gate.stats("p")).toMatchObject({ active: 1, waiting: 0 });
    second.release();
    second.release();
    expect(gate.stats("p")).toMatchObject({ active: 0, waiting: 0 });
  });

  it("refuses at once a signal that aborted before the upload arrived", async () => {
    const gate = new UploadGate();
    const gone = new AbortController();
    gone.abort();
    await expect(gate.acquire("p", gone.signal)).rejects.toMatchObject({ name: "UploadInterrupted", reason: "client-aborted" });
    expect(gate.stats("p")).toMatchObject({ active: 0, waiting: 0, admitted: 0 });
  });

  it("removes a waiter whose client goes away from the queue, so it never takes a slot", async () => {
    const gate = new UploadGate({ active: 1, waiting: 4 });
    const holder = await gate.acquire("p");
    const gone = new AbortController();
    const leaving = gate.acquire("p", gone.signal);
    const staying = gate.acquire("p");
    expect(gate.stats("p").waiting).toBe(2);
    gone.abort();
    await expect(leaving).rejects.toMatchObject({ reason: "client-aborted" });
    expect(gate.stats("p").waiting).toBe(1);
    holder.release();
    (await staying).release();
    expect(gate.stats("p")).toEqual({ active: 0, waiting: 0, admitted: 2, expired: 0 });
  });

  it("skips at handover a waiter whose client is already known to be gone, before its close event", async () => {
    const gate = new UploadGate({ active: 1, waiting: 4 });
    const holder = await gate.acquire("p");
    let present = true;
    const ghost = gate.acquire("p", undefined, () => present);
    const real = gate.acquire("p");
    present = false;
    holder.release();
    await expect(ghost).rejects.toMatchObject({ reason: "client-aborted" });
    (await real).release();
    expect(gate.stats("p")).toEqual({ active: 0, waiting: 0, admitted: 2, expired: 0 });
  });

  it("gives the slot back when the client goes away after it was admitted", async () => {
    const gate = new UploadGate({ active: 1, waiting: 1 });
    const gone = new AbortController();
    const slot = await gate.acquire("p", gone.signal);
    const next = gate.acquire("p");
    gone.abort();
    const admitted = await next;
    expect(gate.stats("p")).toMatchObject({ active: 1, waiting: 0 });
    slot.release();
    admitted.release();
    expect(gate.stats("p")).toMatchObject({ active: 0, waiting: 0 });
  });

  it("refuses a waiter not admitted within the queue deadline with 429 and Retry-After", async () => {
    vi.useFakeTimers();
    try {
      const gate = new UploadGate({ active: 1, waiting: 4, queueWaitMs: 1_000 });
      const holder = await gate.acquire("p");
      const waiting = gate.acquire("p");
      const outcome = waiting.catch((e: unknown) => e);
      vi.advanceTimersByTime(999);
      expect(gate.stats("p").waiting).toBe(1);
      vi.advanceTimersByTime(1);
      expect(await outcome).toMatchObject({ status: 429, code: "rate-limited", extra: { retryAfter: 5 } });
      expect(gate.stats("p")).toMatchObject({ active: 1, waiting: 0 });
      holder.release();
      expect(gate.stats("p")).toMatchObject({ active: 0, waiting: 0 });
    } finally {
      vi.useRealTimers();
    }
  });

  it("takes a slot back at the lease deadline, reports it, and hands it to the next waiter", async () => {
    vi.useFakeTimers();
    try {
      const expired: string[] = [];
      const gate = new UploadGate({ active: 1, waiting: 1, leaseMs: 5_000, queueWaitMs: 60_000 }, (p) => expired.push(p));
      const stuck = await gate.acquire("p");
      const next = gate.acquire("p");
      vi.advanceTimersByTime(5_000);
      const slot = await next;
      expect(expired).toEqual(["p"]);
      expect(gate.stats("p")).toMatchObject({ active: 1, waiting: 0, expired: 1 });
      stuck.release();
      expect(gate.stats("p").active).toBe(1);
      slot.release();
      expect(gate.stats("p")).toMatchObject({ active: 0, waiting: 0 });
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps its limits in one place: four running, sixteen waiting, 30 s queue, 20 s idle, 5 min body, 7 min lease", () => {
    expect(UPLOAD_LIMITS).toEqual({
      active: 4, waiting: 16, queueWaitMs: 30_000, bodyIdleMs: 20_000, bodyTotalMs: 300_000, leaseMs: 420_000, retryAfterSeconds: 5,
    });
    expect(new UploadGate().limits).toEqual(UPLOAD_LIMITS);
    expect(() => new UploadGate({ active: 0 })).toThrow(RangeError);
  });
});
