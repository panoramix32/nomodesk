// The `fs` driver (ADR-9): objects as files under one root directory, for development, tests and e2e. The config
// refuses it in production. Every key is checked against the server's key shape and the resolved path must stay inside
// the root (no traversal, whatever the key). A put writes a temporary file next to the target and renames it, so a
// reader never sees half an object and a failed write leaves nothing under the key.
import { randomBytes } from "node:crypto";
import { constants, type Stats } from "node:fs";
import { access, mkdir, open, rename, rm, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Readable } from "node:stream";
import { isAttachmentKey } from "./keys.js";
import { StorageError, toStorageError, type ObjectStore, type StorageStatus } from "./types.js";

export class FsObjectStore implements ObjectStore {
  private readonly root: string;

  constructor(rootDir: string) {
    if (rootDir.trim() === "") throw new Error("the fs storage driver needs a directory");
    this.root = path.resolve(rootDir);
  }

  /** The absolute path of a key, or a `StorageError` `invalid-key` when the key is not one the server generates. */
  pathOf(key: string): string {
    if (!isAttachmentKey(key)) throw new StorageError("invalid-key");
    const target = path.resolve(this.root, ...key.split("/"));
    const relative = path.relative(this.root, target);
    if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) throw new StorageError("invalid-key");
    return target;
  }

  async put(key: string, body: Buffer, _contentType: string): Promise<void> {
    const target = this.pathOf(key);
    const temporary = `${target}.${randomBytes(8).toString("hex")}.part`;
    try {
      await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
      await writeFile(temporary, body, { flag: "wx", mode: 0o600 });
      await rename(temporary, target);
    } catch (error) {
      await rm(temporary, { force: true }).catch(() => {});
      throw toStorageError(error);
    }
  }

  async get(key: string): Promise<Readable> {
    const target = this.pathOf(key);
    let stats: Stats;
    const handle = await open(target, constants.O_RDONLY).catch((error: unknown) => {
      throw toStorageError(error);
    });
    try {
      stats = await handle.stat();
    } catch (error) {
      await handle.close().catch(() => {});
      throw toStorageError(error);
    }
    if (!stats.isFile()) {
      await handle.close().catch(() => {});
      throw new StorageError("not-found");
    }
    return handle.createReadStream({ autoClose: true });
  }

  async delete(key: string): Promise<void> {
    const target = this.pathOf(key);
    try {
      await unlink(target);
    } catch (error) {
      if ((error as { code?: unknown }).code === "ENOENT") return;
      throw toStorageError(error);
    }
  }

  async status(): Promise<StorageStatus> {
    try {
      await mkdir(this.root, { recursive: true, mode: 0o700 });
      await access(this.root, constants.R_OK | constants.W_OK);
      return "ok";
    } catch {
      return "error";
    }
  }
}
