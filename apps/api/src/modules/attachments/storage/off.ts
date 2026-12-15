// `STORAGE_DRIVER=off` (SPEC §8): uploads answer 503 `storage.unavailable`, health reports "off", the rest of the app works.
import type { Readable } from "node:stream";
import { StorageError, type ObjectStore, type StorageStatus } from "./types.js";

export class OffObjectStore implements ObjectStore {
  async put(): Promise<void> {
    throw new StorageError("off");
  }

  async get(): Promise<Readable> {
    throw new StorageError("off");
  }

  async delete(): Promise<void> {
    throw new StorageError("off");
  }

  async status(): Promise<StorageStatus> {
    return "off";
  }
}
