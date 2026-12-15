import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { isAppError } from "../../lib/problem.js";
import { collectLimited } from "./receive.js";
import { canDeleteAttachment, removeObjects, storageProblem, type OrphanReport } from "./service.js";
import { StorageError, type ObjectStore } from "./storage/types.js";
import { UPLOADS_ACTIVE_PER_PRACTICE, UPLOADS_WAITING_PER_PRACTICE, UploadGate } from "./upload-gate.js";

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
  it("lets the active uploads of a practice run, queues the next in arrival order, refuses beyond the waiting room and ignores a second release", async () => {
    const gate = new UploadGate(2, 1);
    const first = await gate.acquire("p1");
    const second = await gate.acquire("p1");
    const order: string[] = [];
    const third = gate.acquire("p1").then((release) => {
      order.push("third");
      return release;
    });
    expect(gate.stats("p1")).toEqual({ active: 2, waiting: 1 });
    await expect(gate.acquire("p1")).rejects.toMatchObject({ status: 429, code: "rate-limited" });
    // another practice is not held up
    const other = await gate.acquire("p2");
    first();
    first();
    const releaseThird = await third;
    expect(order).toEqual(["third"]);
    expect(gate.stats("p1")).toEqual({ active: 2, waiting: 0 });
    second();
    releaseThird();
    other();
    expect(gate.stats("p1")).toEqual({ active: 0, waiting: 0 });
    expect(gate.stats("p2")).toEqual({ active: 0, waiting: 0 });
  });

  it("defaults to four running and sixteen waiting per practice", () => {
    const gate = new UploadGate();
    expect([gate.active, gate.waiting]).toEqual([UPLOADS_ACTIVE_PER_PRACTICE, UPLOADS_WAITING_PER_PRACTICE]);
    expect([UPLOADS_ACTIVE_PER_PRACTICE, UPLOADS_WAITING_PER_PRACTICE]).toEqual([4, 16]);
  });
});
