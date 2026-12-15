import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import { DeleteObjectCommand, GetObjectCommand, HeadBucketCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { FsObjectStore } from "./fs.js";
import { createObjectStore } from "./index.js";
import { attachmentKey, isAttachmentKey } from "./keys.js";
import { OffObjectStore } from "./off.js";
import { S3ObjectStore, type S3Sender } from "./s3.js";
import { StorageError, toStorageError } from "./types.js";

const key = () => attachmentKey({ practiceId: randomUUID(), clientId: randomUUID(), matterId: randomUUID(), attachmentId: randomUUID() });

async function read(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk as Buffer));
  return Buffer.concat(chunks);
}

const BAD_KEYS = [
  "../../etc/passwd",
  "p/../../x",
  "/etc/passwd",
  "p/a/c/b/m/c/d",
  `${key()}/..`,
  `${key()}.pdf`,
  `${key()}\\x`,
  key().toUpperCase(),
  `${key()}\n`,
  "",
];

describe("attachment keys", () => {
  it("are made of ids only and nothing else is accepted", () => {
    const k = key();
    expect(k).toMatch(/^p\/[0-9a-f-]{36}\/c\/[0-9a-f-]{36}\/m\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/);
    expect(isAttachmentKey(k)).toBe(true);
    for (const bad of BAD_KEYS) expect(isAttachmentKey(bad), bad).toBe(false);
  });

  it("refuse to build from a part that is not a uuid", () => {
    expect(() => attachmentKey({ practiceId: "..", clientId: randomUUID(), matterId: randomUUID(), attachmentId: randomUUID() })).toThrow();
    expect(() => attachmentKey({ practiceId: randomUUID(), clientId: randomUUID(), matterId: randomUUID(), attachmentId: "a/b" })).toThrow();
  });
});

describe("FsObjectStore", () => {
  const dirs: string[] = [];
  const tempRoot = () => {
    const dir = mkdtempSync(path.join(tmpdir(), "nomodesk-fs-store-"));
    dirs.push(dir);
    return dir;
  };
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it("stores, reads back byte-identical and deletes, leaving no temporary file", async () => {
    const root = tempRoot();
    const store = new FsObjectStore(root);
    const k = key();
    const bytes = Buffer.from([0, 1, 2, 255, 254, 10, 13]);
    await store.put(k, bytes, "application/pdf");
    expect((await read(await store.get(k))).equals(bytes)).toBe(true);
    const leaf = path.dirname(store.pathOf(k));
    expect(readdirSync(leaf)).toEqual([path.basename(k)]);
    await store.delete(k);
    expect(existsSync(store.pathOf(k))).toBe(false);
    await expect(store.delete(k)).resolves.toBeUndefined();
  });

  it("keeps every object under its root and refuses any key it did not generate", async () => {
    const root = tempRoot();
    const store = new FsObjectStore(path.join(root, "objects"));
    const outside = path.join(root, "outside.txt");
    writeFileSync(outside, "keep");
    for (const bad of BAD_KEYS) {
      await expect(store.put(bad, Buffer.from("x"), "text/plain"), bad).rejects.toMatchObject({ kind: "invalid-key" });
      await expect(store.get(bad), bad).rejects.toMatchObject({ kind: "invalid-key" });
      await expect(store.delete(bad), bad).rejects.toMatchObject({ kind: "invalid-key" });
    }
    expect(existsSync(outside)).toBe(true);
    expect(store.pathOf(key()).startsWith(path.join(root, "objects") + path.sep)).toBe(true);
  });

  it("answers not-found for a missing object without the path in the error", async () => {
    const store = new FsObjectStore(tempRoot());
    const k = key();
    const error = (await store.get(k).catch((e: unknown) => e)) as StorageError;
    expect(error).toBeInstanceOf(StorageError);
    expect(error.kind).toBe("not-found");
    expect(String(error.message)).not.toContain(k);
    expect(JSON.stringify(error)).not.toContain(k);
  });

  it("reports ok for a writable root and error when the root cannot be a directory", async () => {
    const root = tempRoot();
    expect(await new FsObjectStore(path.join(root, "new", "dir")).status()).toBe("ok");
    const file = path.join(root, "a-file");
    writeFileSync(file, "x");
    expect(await new FsObjectStore(file).status()).toBe("error");
  });

  it("maps a failed write to unavailable and leaves nothing under the key", async () => {
    const root = tempRoot();
    const blocker = path.join(root, "p");
    writeFileSync(blocker, "not a directory");
    const store = new FsObjectStore(root);
    const k = key();
    await expect(store.put(k, Buffer.from("x"), "text/plain")).rejects.toMatchObject({ kind: "unavailable" });
    expect(readdirSync(root)).toEqual(["p"]);
  });
});

class StubS3 implements S3Sender {
  sent: unknown[] = [];
  fail: unknown = null;
  body: unknown = Readable.from([Buffer.from("bytes")]);
  async send(command: unknown): Promise<unknown> {
    this.sent.push(command);
    if (this.fail) throw this.fail;
    if (command instanceof GetObjectCommand) return { Body: this.body };
    return {};
  }
}

const providerError = (name: string, status: number) =>
  Object.assign(new Error(`provider says: bucket fake-bucket key p/secret/path AKIA-fake-not-a-secret at http://garage:3900`), {
    name,
    $metadata: { httpStatusCode: status },
  });

describe("S3ObjectStore (stubbed client; never run here against a real S3-compatible service)", () => {
  it("sends put, get, delete and head with the configured bucket and the key only", async () => {
    const client = new StubS3();
    const store = new S3ObjectStore(client, "nomodesk-files");
    const k = key();
    await store.put(k, Buffer.from("abc"), "application/pdf");
    expect(await read(await store.get(k))).toEqual(Buffer.from("bytes"));
    await store.delete(k);
    expect(await store.status()).toBe("ok");

    const [put, get, del, head] = client.sent as [PutObjectCommand, GetObjectCommand, DeleteObjectCommand, HeadBucketCommand];
    expect(put).toBeInstanceOf(PutObjectCommand);
    expect(put.input).toMatchObject({ Bucket: "nomodesk-files", Key: k, ContentType: "application/pdf", ContentLength: 3 });
    expect(get).toBeInstanceOf(GetObjectCommand);
    expect(get.input).toEqual({ Bucket: "nomodesk-files", Key: k });
    expect(del).toBeInstanceOf(DeleteObjectCommand);
    expect(del.input).toEqual({ Bucket: "nomodesk-files", Key: k });
    expect(head).toBeInstanceOf(HeadBucketCommand);
    expect(head.input).toEqual({ Bucket: "nomodesk-files" });
  });

  it("refuses a key it did not generate before anything is sent", async () => {
    const client = new StubS3();
    const store = new S3ObjectStore(client, "b");
    await expect(store.put("../x", Buffer.from("x"), "text/plain")).rejects.toMatchObject({ kind: "invalid-key" });
    await expect(store.get("p/x")).rejects.toMatchObject({ kind: "invalid-key" });
    expect(client.sent).toHaveLength(0);
  });

  it("maps provider failures to not-found or unavailable without the provider's message", async () => {
    const client = new StubS3();
    const store = new S3ObjectStore(client, "b");
    const k = key();

    client.fail = providerError("NoSuchKey", 404);
    const missing = (await store.get(k).catch((e: unknown) => e)) as StorageError;
    expect(missing).toMatchObject({ kind: "not-found", causeCode: "NoSuchKey" });

    client.fail = providerError("InternalError", 500);
    const down = (await store.put(k, Buffer.from("x"), "text/plain").catch((e: unknown) => e)) as StorageError;
    expect(down).toMatchObject({ kind: "unavailable", causeCode: "InternalError" });
    for (const error of [missing, down]) {
      const text = `${error.message} ${JSON.stringify(error)} ${String(error.stack)}`;
      for (const secret of ["provider says", "fake-bucket", "p/secret", "AKIA", "garage:3900", k]) expect(text).not.toContain(secret);
    }

    expect(await store.status()).toBe("error");
    client.fail = providerError("NotFound", 404);
    await expect(store.delete(k)).resolves.toBeUndefined();
    client.fail = providerError("AccessDenied", 403);
    await expect(store.delete(k)).rejects.toMatchObject({ kind: "unavailable" });
  });

  it("reads a web stream body and refuses a response without a body", async () => {
    const client = new StubS3();
    const store = new S3ObjectStore(client, "b");
    client.body = { transformToWebStream: () => new Blob([Buffer.from("web")]).stream() };
    expect((await read(await store.get(key()))).toString()).toBe("web");
    client.body = undefined;
    await expect(store.get(key())).rejects.toMatchObject({ kind: "not-found" });
  });
});

describe("OffObjectStore and the driver choice", () => {
  it("refuses every call and reports off", async () => {
    const store = new OffObjectStore();
    await expect(store.put()).rejects.toMatchObject({ kind: "off" });
    await expect(store.get()).rejects.toMatchObject({ kind: "off" });
    await expect(store.delete()).rejects.toMatchObject({ kind: "off" });
    expect(await store.status()).toBe("off");
  });

  const env = {
    STORAGE_DRIVER: "fs" as const,
    STORAGE_FS_DIR: path.join(tmpdir(), "nomodesk-never-created"),
    S3_FORCE_PATH_STYLE: true,
  };
  const injected = { put: async () => {}, get: async () => Readable.from([]), delete: async () => {}, status: async () => "ok" as const };

  it("uses an injected store, except that off always wins", () => {
    expect(createObjectStore(env, injected)).toBe(injected);
    expect(createObjectStore({ ...env, STORAGE_DRIVER: "off" }, injected)).toBeInstanceOf(OffObjectStore);
    expect(createObjectStore(env)).toBeInstanceOf(FsObjectStore);
    expect(() => createObjectStore(env, { put: 1 })).toThrow();
  });

  it("builds the s3 driver from the configuration", () => {
    const store = createObjectStore({
      ...env,
      STORAGE_DRIVER: "s3",
      S3_ENDPOINT: "http://garage.test:3900",
      S3_BUCKET: "nomodesk",
      S3_ACCESS_KEY_ID: "fake-access-key-id",
      S3_SECRET_ACCESS_KEY: "fake-secret-not-a-secret",
    });
    expect(store).toBeInstanceOf(S3ObjectStore);
    expect(() => createObjectStore({ ...env, STORAGE_DRIVER: "s3" })).toThrow();
  });

  it("maps a plain error to unavailable and keeps only a short code", () => {
    expect(toStorageError(Object.assign(new Error("/srv/data/p/x"), { code: "EACCES" }))).toMatchObject({ kind: "unavailable", causeCode: "EACCES" });
    expect(toStorageError(Object.assign(new Error("x"), { code: "ENOENT" })).kind).toBe("not-found");
    expect(toStorageError({ code: "has spaces and /path" }).causeCode).toBeNull();
    expect(toStorageError("string").kind).toBe("unavailable");
  });
});
