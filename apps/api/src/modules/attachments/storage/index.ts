// Picks the object store from the configuration (SPEC §8): an injected store first (tests), then STORAGE_DRIVER.
import type { Env } from "../../../config/env.js";
import { FsObjectStore } from "./fs.js";
import { OffObjectStore } from "./off.js";
import { createS3Client, S3ObjectStore } from "./s3.js";
import type { ObjectStore } from "./types.js";

export { attachmentKey, isAttachmentKey, KEY_PATTERN } from "./keys.js";
export { FsObjectStore } from "./fs.js";
export { OffObjectStore } from "./off.js";
export { S3ObjectStore } from "./s3.js";
export { StorageError, toStorageError, type ObjectStore, type StorageStatus } from "./types.js";

type StorageEnv = Pick<
  Env,
  | "STORAGE_DRIVER"
  | "STORAGE_FS_DIR"
  | "S3_ENDPOINT"
  | "S3_REGION"
  | "S3_BUCKET"
  | "S3_ACCESS_KEY_ID"
  | "S3_SECRET_ACCESS_KEY"
  | "S3_FORCE_PATH_STYLE"
>;

function isObjectStore(value: unknown): value is ObjectStore {
  if (value === null || typeof value !== "object") return false;
  const store = value as Record<string, unknown>;
  return ["put", "get", "delete", "status"].every((name) => typeof store[name] === "function");
}

/**
 * The store for this configuration. `injected` (a test double handed to `buildApp({ storage })`) wins unless the
 * driver is `off`: switching storage off always switches it off.
 */
export function createObjectStore(env: StorageEnv, injected?: unknown): ObjectStore {
  if (env.STORAGE_DRIVER === "off") return new OffObjectStore();
  if (injected !== undefined) {
    if (!isObjectStore(injected)) throw new Error("the injected storage does not implement put, get, delete and status");
    return injected;
  }
  if (env.STORAGE_DRIVER === "fs") return new FsObjectStore(env.STORAGE_FS_DIR);
  if (!env.S3_BUCKET) throw new Error("STORAGE_DRIVER=s3 needs S3_BUCKET");
  return new S3ObjectStore(createS3Client(env), env.S3_BUCKET);
}
