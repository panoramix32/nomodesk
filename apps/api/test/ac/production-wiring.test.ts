// Wave 3 acceptance tests of the production wiring that run in the unit step (SPEC §8, §11.4, ADR-30): the storage driver
// the configuration loader chooses, and the storage-check command run against an in-memory object store. The wiring of the
// files themselves (compose, Caddy, smoke script) is checked by the repository checks.
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "../../src/config/env.js";
import { isAttachmentKey } from "../../src/modules/attachments/storage/index.js";
import { MemoryStore } from "../helpers/ac/store.js";

const here = path.dirname(fileURLToPath(import.meta.url));

const S3_ENV = {
  S3_ENDPOINT: "http://storage.example.test:3900",
  S3_BUCKET: "test-bucket",
  S3_ACCESS_KEY_ID: "fake-access-key-id",
  S3_SECRET_ACCESS_KEY: "fake-secret-access-key-not-a-secret",
};

const load = (env: Record<string, string>) => loadConfig({ NODE_ENV: "test", ...env });

describe("AC-OPS-3: the storage driver default", () => {
  it("AC-OPS-3: the loader resolves s3 with the four S3 variables and no driver, off with none or with STORAGE_DRIVER=off, and refuses S3_ENDPOINT alone naming S3_BUCKET", () => {
    expect(load(S3_ENV).STORAGE_DRIVER, "the four variables, no driver").toBe("s3");
    expect(load({}).STORAGE_DRIVER, "none of the variables").toBe("off");
    expect(load({ ...S3_ENV, STORAGE_DRIVER: "off" }).STORAGE_DRIVER, "the four variables and STORAGE_DRIVER=off").toBe("off");
    let refusal: unknown = null;
    try {
      load({ S3_ENDPOINT: S3_ENV.S3_ENDPOINT });
    } catch (error) {
      refusal = error;
    }
    expect(refusal, "only S3_ENDPOINT is refused").toBeInstanceOf(ConfigError);
    expect((refusal as ConfigError).variables).toContain("S3_BUCKET");
    expect((refusal as ConfigError).message).toContain("S3_BUCKET");
  });
});

const MIB = 1024 * 1024;

/** Mirrors the real drivers: only the key shape of an attachment is stored, read or deleted. */
class StrictStore extends MemoryStore {
  readonly putSizes: number[] = [];
  override async put(key: string, body: Buffer, contentType: string): Promise<void> {
    if (!isAttachmentKey(key)) throw Object.assign(new Error("invalid key"), { code: "invalid-key" });
    this.putSizes.push(body.length);
    return super.put(key, body, contentType);
  }
  override async delete(key: string): Promise<void> {
    if (!isAttachmentKey(key)) throw Object.assign(new Error("invalid key"), { code: "invalid-key" });
    return super.delete(key);
  }
}

/** The store of the second case: what it reads back is not what was written. */
class CorruptStore extends StrictStore {
  override async get(key: string) {
    const stream = await super.get(key);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(chunk as Buffer);
    const bytes = Buffer.concat(chunks);
    bytes[0] = (bytes[0] ?? 0) ^ 0xff;
    const { Readable } = await import("node:stream");
    return Readable.from([bytes]);
  }
}

type RunStorageCheck = (store: unknown, output?: { write(text: string): unknown }) => Promise<number>;

async function storageCheck(): Promise<RunStorageCheck> {
  const file = path.resolve(here, "../../src/cli/storage-check.ts");
  expect(existsSync(file), "apps/api/src/cli/storage-check.ts exists").toBe(true);
  const exitCode = process.exitCode;
  const mod = (await import(file)) as { runStorageCheck?: unknown };
  process.exitCode = exitCode;
  expect(typeof mod.runStorageCheck, "storage-check exports runStorageCheck(store, output?) that returns the exit code").toBe("function");
  return mod.runStorageCheck as RunStorageCheck;
}

describe("AC-OPS-6: storage-check against an in-memory store", () => {
  it("AC-OPS-6: storage-check writes one object of 1 MB, reads it back byte-identical, deletes it, finds it gone and returns 0, and returns 1 for a store whose get gives other bytes, leaving 0 objects in both cases", async () => {
    const run = await storageCheck();
    const lines: string[] = [];
    const output = { write: (text: string) => lines.push(text) };

    const good = new StrictStore();
    expect(await run(good, output), "a store that behaves").toBe(0);
    expect(good.putSizes, "one object of 1 MB").toEqual([MIB]);
    expect(good.objects.size, "no object left behind").toBe(0);

    const corrupt = new CorruptStore();
    expect(await run(corrupt, output), "a store that reads back other bytes").toBe(1);
    expect(corrupt.putSizes, "one object of 1 MB").toEqual([MIB]);
    expect(corrupt.objects.size, "no object left behind").toBe(0);
    expect(lines.join("\n"), "no key in the output").not.toMatch(/p[/][0-9a-f-]{36}[/]/);
  });
});
