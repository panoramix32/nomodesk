"use client";
// Unsent drafts, kept in memory next to the QueryClient (the same lifetime as the other caches of the page). A composer or
// an edit form writes its state here on every change and reads it back when it is mounted again, so leaving the screen
// without closing the form (a link, the lookup, the browser's Back button, a failed read that redraws the page) does not
// lose what was typed. A draft is removed only when the entry was saved or the user discarded it.
// Nothing is written to localStorage or sessionStorage: a note can be privileged and must not sit in browser storage.
// A reload empties the memory, which is why the page asks before it is reloaded (unloadGuard.ts).
import type { QueryClient } from "@tanstack/react-query";
import { holdUnloadGuard } from "./unloadGuard";
import type { EntryDraft, NextStepDraft } from "./form";

/** What the head of the composer can show before the matter page arrives (the caller already knows it). */
export interface MatterHint {
  code: string;
  title: string;
  clientName: string;
}

/** The whole state of a composer: the entry, the new next step, the author, the "mark done" box and the chosen files. */
export interface ComposerSnapshot {
  draft: EntryDraft;
  next: NextStepDraft;
  authorId: string;
  complete: boolean;
  files: File[];
  /** The user wrote the dates, so a business date that arrives later must not replace them. */
  dateTouched: boolean;
  nextDateTouched: boolean;
}

export interface EditSnapshot {
  draft: EntryDraft;
}

/** Where a Today composer was opened (so the Today screen can open it again). */
export interface TodayMeta {
  matterId: string;
  actionId?: string;
  hint: MatterHint;
}

export const matterDraftKey = (matterId: string): string => `matter:${matterId}`;
export const todayDraftKey = (matterId: string, actionId: string | undefined): string =>
  `today:${matterId}:${actionId ?? ""}`;
export const editDraftKey = (eventId: string): string => `edit:${eventId}`;

interface Stored {
  snapshot: unknown;
  meta: TodayMeta | undefined;
}

let storeCounter = 0;

export class DraftStore {
  private items = new Map<string, Stored>();
  private guardId = `drafts-${(storeCounter += 1)}`;

  has(key: string): boolean {
    return this.items.has(key);
  }

  get<T>(key: string): T | undefined {
    return this.items.get(key)?.snapshot as T | undefined;
  }

  /** Keeps the snapshot while the form holds something worth keeping; an empty form leaves nothing behind. */
  set(key: string, snapshot: unknown, keep: boolean, meta?: TodayMeta): void {
    if (keep) this.items.set(key, { snapshot, meta });
    else this.items.delete(key);
    this.syncGuard();
  }

  clear(key: string): void {
    if (this.items.delete(key)) this.syncGuard();
  }

  /** The Today composer that holds a draft, if there is one. */
  findToday(): { key: string; meta: TodayMeta } | undefined {
    for (const [key, stored] of this.items) {
      if (key.startsWith("today:") && stored.meta) return { key, meta: stored.meta };
    }
    return undefined;
  }

  private syncGuard(): void {
    holdUnloadGuard(this.guardId, this.items.size > 0);
  }
}

const stores = new WeakMap<QueryClient, DraftStore>();

export function draftsOf(queryClient: QueryClient): DraftStore {
  let store = stores.get(queryClient);
  if (!store) {
    store = new DraftStore();
    stores.set(queryClient, store);
  }
  return store;
}
