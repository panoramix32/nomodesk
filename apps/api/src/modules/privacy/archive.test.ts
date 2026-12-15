import { Readable } from "node:stream";
import AdmZip from "adm-zip";
import { ZipArchive } from "archiver";
import { describe, expect, it } from "vitest";
import { StorageError } from "../attachments/storage/types.js";
import { writeClientArchive, type ArchiveReporter } from "./archive.js";
import type { ClientArchivePlan } from "./service.js";

function plan(files: Array<{ id: string; key: string; path: string }>): ClientArchivePlan {
  return {
    documents: [
      { name: "client.json", body: '{"client":{"id":"c"}}' },
      { name: "access-log.json", body: '{"entries":[]}' },
    ],
    files: files.map((f) => ({ attachmentId: f.id, storageKey: f.key, path: f.path, sizeBytes: 1, sha256: "x" })),
    counts: { matterCount: 0, stepCount: 0, eventCount: 0, linkCount: 0, fileCount: files.length, invoiceCount: 0, paymentCount: 0 },
    manifest: (missing) => JSON.stringify({ missingAttachmentIds: missing, complete: missing.length === 0 }),
    incompleteNotice: (n) => `INCOMPLETE ${n}`,
  };
}

/** Collects what the archive emits; resolves when it ends, closes or errors. */
function collect(archive: ZipArchive): Promise<{ bytes: Buffer; error: unknown }> {
  const chunks: Buffer[] = [];
  return new Promise((resolve) => {
    let error: unknown = null;
    archive.on("data", (chunk: Buffer) => chunks.push(chunk));
    archive.on("error", (e) => {
      error = e;
    });
    archive.on("end", () => resolve({ bytes: Buffer.concat(chunks), error }));
    archive.on("close", () => resolve({ bytes: Buffer.concat(chunks), error }));
  });
}

function reporter() {
  const seen = { missing: [] as string[], failed: [] as Array<string | null> };
  const report: ArchiveReporter = {
    missing: (id) => seen.missing.push(id),
    failed: (_error, id) => seen.failed.push(id),
  };
  return { seen, report };
}

const store = (objects: Record<string, Buffer | (() => Readable)>) => ({
  async get(key: string): Promise<Readable> {
    const object = objects[key];
    if (object === undefined) throw new StorageError("not-found", "NoSuchKey");
    return typeof object === "function" ? object() : Readable.from([object]);
  },
});

const entries = (bytes: Buffer) =>
  new Map(new AdmZip(bytes).getEntries().map((e) => [e.entryName, e.getData().toString("utf8")] as const));

describe("writeClientArchive", () => {
  it("writes the documents, the files and the manifest last, as a valid ZIP", async () => {
    const archive = new ZipArchive();
    const out = collect(archive);
    const { seen, report } = reporter();
    await writeClientArchive(
      archive,
      plan([
        { id: "a1", key: "k1", path: "files/Φ-2026-041/Αίτηση.pdf" },
        { id: "a2", key: "k2", path: "files/Φ-2026-041/Αίτηση (2).pdf" },
      ]),
      store({ k1: Buffer.from("one"), k2: Buffer.from("two") }),
      report,
    );
    const { bytes, error } = await out;
    expect(error).toBeNull();
    const names = [...entries(bytes).keys()];
    expect(names).not.toContain("INCOMPLETE.txt");
    expect(names).toEqual(["client.json", "access-log.json", "files/Φ-2026-041/Αίτηση.pdf", "files/Φ-2026-041/Αίτηση (2).pdf", "manifest.json"]);
    expect(entries(bytes).get("files/Φ-2026-041/Αίτηση (2).pdf")).toBe("two");
    expect(seen).toEqual({ missing: [], failed: [] });
  });

  it("is still a valid ZIP with no files", async () => {
    const archive = new ZipArchive();
    const out = collect(archive);
    const { report } = reporter();
    await writeClientArchive(archive, plan([]), store({}), report);
    const { bytes } = await out;
    expect([...entries(bytes).keys()]).toEqual(["client.json", "access-log.json", "manifest.json"]);
  });

  it("skips a missing object, reports it by id and lists it in the manifest", async () => {
    const archive = new ZipArchive();
    const out = collect(archive);
    const { seen, report } = reporter();
    await writeClientArchive(
      archive,
      plan([
        { id: "a1", key: "gone", path: "files/F/a.pdf" },
        { id: "a2", key: "k2", path: "files/F/b.pdf" },
      ]),
      store({ k2: Buffer.from("b") }),
      report,
    );
    const files = entries((await out).bytes);
    expect(files.has("files/F/a.pdf")).toBe(false);
    expect(files.get("files/F/b.pdf")).toBe("b");
    expect([...files.keys()].slice(-2)).toEqual(["INCOMPLETE.txt", "manifest.json"]);
    expect(files.get("INCOMPLETE.txt")).toBe("INCOMPLETE 1");
    expect(JSON.parse(files.get("manifest.json") ?? "{}")).toEqual({ missingAttachmentIds: ["a1"], complete: false });
    expect(seen).toEqual({ missing: ["a1"], failed: [] });
  });

  it("destroys the archive when a stored file breaks mid-stream, so no complete ZIP comes out, and never with the raw error", async () => {
    const archive = new ZipArchive();
    const out = collect(archive);
    const { seen, report } = reporter();
    const path = "/var/lib/garage/data/p/practice/c/client/m/matter/attachment";
    const broken = () =>
      new Readable({
        read() {
          this.push(Buffer.alloc(1024, 1));
          this.destroy(Object.assign(new Error(`ENOENT: no such file, open ${path}`), { code: "EIO", path }));
        },
      });
    await writeClientArchive(archive, plan([{ id: "a1", key: "k1", path: "files/F/a.pdf" }]), store({ k1: broken }), report);
    const { bytes, error } = await out;
    expect(archive.destroyed).toBe(true);
    expect(error).toBeInstanceOf(StorageError);
    expect(JSON.stringify({ message: (error as Error).message, ...(error as object) })).not.toContain("/var/lib");
    expect(() => new AdmZip(bytes).getEntries()).toThrow();
    expect(seen.failed).toEqual(["a1"]);
  });

  it("destroys the archive when the store is unavailable", async () => {
    const archive = new ZipArchive();
    const out = collect(archive);
    const { seen, report } = reporter();
    const failing = {
      async get(): Promise<Readable> {
        throw new StorageError("unavailable", "TimeoutError");
      },
    };
    await writeClientArchive(archive, plan([{ id: "a1", key: "k1", path: "files/F/a.pdf" }]), failing, report);
    const { bytes } = await out;
    expect(archive.destroyed).toBe(true);
    expect(() => new AdmZip(bytes).getEntries()).toThrow();
    expect(seen.failed).toEqual(["a1"]);
  });

  it("stops quietly when the archive was destroyed by the consumer", async () => {
    const archive = new ZipArchive();
    const out = collect(archive);
    const { seen, report } = reporter();
    archive.destroy();
    await writeClientArchive(archive, plan([{ id: "a1", key: "k1", path: "files/F/a.pdf" }]), store({ k1: Buffer.from("x") }), report);
    await out;
    expect(seen.failed).toHaveLength(1);
  });
});
