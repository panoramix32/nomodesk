import { mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { isAttachmentKey, StorageError } from "../modules/attachments/storage/index.js";
import { isEntryFile, PROBE_BYTES, PROBE_RESERVED_ID, probeKey, runStorageCheck } from "./storage-check.js";

/** A store that keeps objects in memory, refuses non-attachment keys and records every call. */
class FakeStore {
  readonly objects = new Map<string, Buffer>();
  readonly calls: string[] = [];
  state: "ok" | "off" | "error" = "ok";
  failPut: unknown = null;
  failDelete: unknown = null;
  /** delete() reports success but keeps the object. */
  keepOnDelete = false;
  /** get() of a missing object fails with this instead of not-found. */
  missingError: unknown = null;

  async status() {
    this.calls.push("status");
    return this.state;
  }
  async put(key: string, body: Buffer) {
    this.calls.push("put");
    if (!isAttachmentKey(key)) throw new StorageError("invalid-key");
    if (this.failPut) throw this.failPut;
    this.objects.set(key, Buffer.from(body));
  }
  async get(key: string) {
    this.calls.push("get");
    const body = this.objects.get(key);
    if (!body) throw this.missingError ?? Object.assign(new Error(`NoSuchKey ${key}`), { name: "NoSuchKey" });
    return Readable.from([body.subarray(0, 1000), body.subarray(1000)]);
  }
  async delete(key: string) {
    this.calls.push("delete");
    if (this.failDelete) throw this.failDelete;
    if (!this.keepOnDelete) this.objects.delete(key);
  }
}

async function run(store: FakeStore) {
  const lines: string[] = [];
  const code = await runStorageCheck(store, { write: (text: string) => lines.push(text) });
  return { code, text: lines.join("") };
}

describe("storage-check", () => {
  it("builds probe keys of the attachment shape under the reserved nil uuid", () => {
    const key = probeKey();
    expect(isAttachmentKey(key)).toBe(true);
    expect(key.startsWith(`p/${PROBE_RESERVED_ID}/c/${PROBE_RESERVED_ID}/m/${PROBE_RESERVED_ID}/`)).toBe(true);
    expect(probeKey()).not.toBe(key);
  });

  it("passes on a store that behaves, in the order status, write, read, delete, gone", async () => {
    const store = new FakeStore();
    const { code, text } = await run(store);
    expect(code).toBe(0);
    expect(store.calls).toEqual(["status", "put", "get", "delete", "get"]);
    expect(store.objects.size).toBe(0);
    expect(text).toContain(`${PROBE_BYTES} bytes`);
    expect(text).toContain("passed");
  });

  it("fails without writing when the store is off", async () => {
    const store = new FakeStore();
    store.state = "off";
    const { code, text } = await run(store);
    expect(code).toBe(1);
    expect(store.calls).toEqual(["status"]);
    expect(text).toContain('step "status"');
  });

  it("names the write step and the provider code, never the provider message", async () => {
    const store = new FakeStore();
    store.failPut = Object.assign(new Error("bucket app at http://storage:3900 with key GK123 refused"), {
      Code: "NoSuchBucket",
    });
    const { code, text } = await run(store);
    expect(code).toBe(1);
    expect(text).toContain('step "write": unavailable (NoSuchBucket)');
    expect(text).not.toMatch(/storage:3900|GK123|bucket app/);
    expect(store.calls).not.toContain("delete");
  });

  it("fails when the object is still readable after the delete", async () => {
    const store = new FakeStore();
    store.keepOnDelete = true;
    const { code, text } = await run(store);
    expect(code).toBe(1);
    expect(text).toContain('step "gone"');
  });

  it("fails when reading the deleted object fails with something other than not-found", async () => {
    const store = new FakeStore();
    store.missingError = Object.assign(new Error("socket hang up"), { code: "ECONNRESET" });
    const { code, text } = await run(store);
    expect(code).toBe(1);
    expect(text).toContain("unavailable (ECONNRESET)");
  });

  it("reports a failed delete and keeps the exit code at 1", async () => {
    const store = new FakeStore();
    store.failDelete = Object.assign(new Error("timeout"), { name: "TimeoutError" });
    const { code, text } = await run(store);
    expect(code).toBe(1);
    expect(text).toContain('step "delete": unavailable (TimeoutError)');
  });

  it("never prints the probe key", async () => {
    const { text } = await run(new FakeStore());
    expect(text).not.toContain(PROBE_RESERVED_ID);
    expect(text).not.toMatch(/p\/[0-9a-f-]{36}\//);
  });
});

describe("isEntryFile", () => {
  it("is true for the started script, also through a symlink, and false otherwise", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "storage-check-"));
    const file = path.join(dir, "script.js");
    writeFileSync(file, "");
    const url = pathToFileURL(file).href;
    expect(isEntryFile(url, file)).toBe(true);
    const link = path.join(dir, "link.js");
    let linked = true;
    try {
      symlinkSync(file, link);
    } catch {
      linked = false; // Windows without the symlink privilege: the plain path case above still runs.
    }
    if (linked) expect(isEntryFile(url, link)).toBe(true);
    expect(isEntryFile(url, path.join(dir, "other.js"))).toBe(false);
    expect(isEntryFile(url, undefined)).toBe(false);
  });
});
