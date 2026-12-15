"use client";
// Files go up after the entry exists, one request per file, in order. The entry is saved whatever happens to a file, so
// a file that did not go up stays on its entry (with its reason and a retry) until it is retried or given up by the
// user: no toast is the only sign, and a refetch never clears it. The store lives next to the QueryClient, so it
// survives the composer closing and a screen change inside the app; the file itself is kept in memory for the retry.
import { NETWORK_ERROR_CODE, isApiError } from "@nomodesk/api-client";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useMemo, useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { useMe } from "@/lib/me";
import { problemKey } from "@/lib/problems";
import { invalidateAfterEventWrite } from "./invalidate";
import { OwnerWatch, personIdOf, watchPerson } from "./owner";
import { holdUnloadGuard } from "./unloadGuard";

export type UploadState = "waiting" | "uploading" | "failed";

export interface UploadItem {
  id: string;
  eventId: string;
  matterId: string;
  /** The person who chose the file. Another person never sees it, and it is never sent under another person's session. */
  owner: string;
  file: File;
  state: UploadState;
  /** Problem code of the last failure (null for a failure with no code); only meaningful when `state` is "failed". */
  code: string | null;
}

const NONE: readonly UploadItem[] = Object.freeze([]);

/** Codes after which the next file of the same run would fail the same way: the rest is marked failed without a request. */
const STOP_CODES = new Set(["rate-limited", "storage.unavailable", "storage.quota-exceeded", "matter.archived"]);

let storeCounter = 0;

export class UploadStore {
  private guardId = `uploads-${(storeCounter += 1)}`;
  private byEvent = new Map<string, readonly UploadItem[]>();
  private listeners = new Set<() => void>();
  private counter = 0;
  readonly watch = new OwnerWatch(() => this.clearAll());

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  get = (eventId: string): readonly UploadItem[] => this.byEvent.get(eventId) ?? NONE;

  private put(eventId: string, list: readonly UploadItem[]): void {
    if (list.length) this.byEvent.set(eventId, list);
    else this.byEvent.delete(eventId);
    // A file that is waiting or on its way is lost if the page is left: the page asks first.
    holdUnloadGuard(
      this.guardId,
      [...this.byEvent.values()].some((items) => items.some((item) => item.state !== "failed")),
    );
    this.listeners.forEach((listener) => listener());
  }

  private update(eventId: string, id: string, change: Partial<UploadItem>): void {
    this.put(
      eventId,
      this.get(eventId).map((item) => (item.id === id ? { ...item, ...change } : item)),
    );
  }

  add(eventId: string, matterId: string, files: readonly File[], owner: string): UploadItem[] {
    const added = files.map((file): UploadItem => {
      this.counter += 1;
      return { id: `upload-${this.counter}`, eventId, matterId, owner, file, state: "waiting", code: null };
    });
    this.put(eventId, [...this.get(eventId), ...added]);
    return added;
  }

  find(eventId: string, id: string): UploadItem | undefined {
    return this.get(eventId).find((item) => item.id === id);
  }

  setState(eventId: string, id: string, state: UploadState, code: string | null = null): void {
    this.update(eventId, id, { state, code });
  }

  /** The file went up, or the user gave it up: it leaves the entry. */
  remove(eventId: string, id: string): void {
    this.put(
      eventId,
      this.get(eventId).filter((item) => item.id !== id),
    );
  }

  /** The person changed: no file of the queue is kept, whatever its state. */
  clearAll(): void {
    for (const eventId of [...this.byEvent.keys()]) this.put(eventId, NONE);
  }

  /** The entry itself is gone (deleted): nothing of it is kept. */
  clear(eventId: string): void {
    this.put(eventId, NONE);
  }
}

const stores = new WeakMap<QueryClient, UploadStore>();

export function uploadsOf(queryClient: QueryClient): UploadStore {
  let store = stores.get(queryClient);
  if (!store) {
    store = new UploadStore();
    stores.set(queryClient, store);
    watchPerson(queryClient, store.watch.bind);
  }
  return store;
}

function codeOf(error: unknown): string | null {
  if (!isApiError(error)) return NETWORK_ERROR_CODE;
  return error.code || null;
}

/** Sends the items one after the other. An item that is already on its way is left alone (a double click is one upload). */
async function run(queryClient: QueryClient, items: readonly UploadItem[]): Promise<void> {
  const store = uploadsOf(queryClient);
  let stopped: string | null = null;
  for (const queued of items) {
    const item = store.find(queued.eventId, queued.id);
    if (!item || item.state === "uploading") continue;
    // The file of a person who is no longer the signed-in one is dropped, not sent.
    if (item.owner !== personIdOf(queryClient)) {
      store.clear(item.eventId);
      continue;
    }
    if (stopped) {
      store.setState(item.eventId, item.id, "failed", stopped);
      continue;
    }
    store.setState(item.eventId, item.id, "uploading");
    try {
      await api.uploadAttachment(item.eventId, item.file);
      store.remove(item.eventId, item.id);
    } catch (error) {
      const code = codeOf(error);
      store.setState(item.eventId, item.id, "failed", code);
      if (code && STOP_CODES.has(code)) stopped = code;
    }
    // The file is on the entry (or the failure is): every screen that shows the entry reads it again.
    void invalidateAfterEventWrite(queryClient, item.matterId);
  }
}

/** Queues the files of a saved entry and sends them. Resolves when the last one has an outcome. */
export function startUploads(
  queryClient: QueryClient,
  eventId: string,
  matterId: string,
  files: readonly File[],
): Promise<void> {
  const owner = personIdOf(queryClient);
  if (files.length === 0 || owner === undefined) return Promise.resolve();
  const added = uploadsOf(queryClient).add(eventId, matterId, files, owner);
  return run(queryClient, added);
}

/** Sends one failed file again. */
export function retryUpload(queryClient: QueryClient, eventId: string, id: string): Promise<void> {
  const item = uploadsOf(queryClient).find(eventId, id);
  if (!item || item.state !== "failed") return Promise.resolve();
  return run(queryClient, [item]);
}

export function useEntryUploads(eventId: string): readonly UploadItem[] {
  const queryClient = useQueryClient();
  const store = uploadsOf(queryClient);
  const person = useMe().data?.person.id;
  const items = useSyncExternalStore(
    store.subscribe,
    () => store.get(eventId),
    () => NONE,
  );
  // Only the files of the signed-in person are shown.
  return useMemo(() => items.filter((item) => item.owner === person), [items, person]);
}

/** Key under `composer.uploads.reasons` for a failure code. */
export function reasonKey(code: string | null): string {
  return code ? problemKey(code) : "generic";
}
