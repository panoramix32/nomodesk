"use client";
// Unsent drafts, kept in memory next to the QueryClient (the same lifetime as the other caches of the page). A composer or
// an edit form writes its state here on every change and reads it back when it is mounted again, so leaving the screen
// without closing the form (a link, the lookup, the browser's Back button, a failed read that redraws the page) does not
// lose what was typed. A draft is removed only when the entry was saved or the user discarded it.
// Every entry carries the person who wrote it: a read for another person (or for nobody known) returns nothing and drops
// the entry, and the store is emptied when the person in the cache changes (owner.ts).
// Nothing is written to localStorage or sessionStorage: a note can be privileged and must not sit in browser storage.
// A reload empties the memory, which is why the page asks before it is reloaded (unloadGuard.ts).
import type { QueryClient } from "@tanstack/react-query";
import { OwnerWatch, watchPerson } from "./owner";
import { holdUnloadGuard } from "./unloadGuard";
import type { EntryDraft, NextStepDraft } from "./form";
import type { LinkDraftItem } from "./links";
import type { DraftKey } from "./keys";
import type { SentEntry } from "./outcome";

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
  /**
   * A save was sent and has no certain answer (it is on its way, or it was lost). Kept with the draft so that coming back
   * to the form shows the unknown outcome again, never a plain draft with a save button.
   */
  attempt: SaveAttempt | null;
  /**
   * The Idempotency-Key of the last request sent for this draft, with the body it was made for (keys.ts). Memory only: a draft
   * that comes back after a reload has none, and the saved-copy check of outcome.ts is the protection then.
   */
  key?: DraftKey | null;
}

/** What was sent, and the ids of the matter's entries read before it was sent (null: that list could not be read). */
export interface SaveAttempt {
  sent: SentEntry;
  known: string[] | null;
}

export interface EditSnapshot {
  draft: EntryDraft;
  /** The draft copy of the entry's links (absent in a draft kept before links could be edited). */
  links?: LinkDraftItem[];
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
  owner: string;
  today: TodayMeta | undefined;
  /** The matter an edit draft belongs to. */
  matterId: string | undefined;
}

/** What a writer says about where the draft belongs. */
export interface DraftMeta {
  today?: TodayMeta;
  matterId?: string;
}

let storeCounter = 0;

export class DraftStore {
  private items = new Map<string, Stored>();
  private guardId = `drafts-${(storeCounter += 1)}`;
  readonly watch = new OwnerWatch(() => this.clearAll());

  /** The entry of this person, or undefined; an entry of anybody else is dropped on the spot. */
  private entry(key: string, owner: string | undefined): Stored | undefined {
    const stored = this.items.get(key);
    if (!stored || owner === undefined) return undefined;
    if (stored.owner !== owner) {
      this.items.delete(key);
      this.syncGuard();
      return undefined;
    }
    return stored;
  }

  has(key: string, owner: string | undefined): boolean {
    return this.entry(key, owner) !== undefined;
  }

  get<T>(key: string, owner: string | undefined): T | undefined {
    return this.entry(key, owner)?.snapshot as T | undefined;
  }

  /** Keeps the snapshot while the form holds something; an empty form leaves nothing. Nothing is kept for nobody. */
  set(key: string, snapshot: unknown, keep: boolean, owner: string | undefined, meta: DraftMeta = {}): void {
    if (keep && owner !== undefined) {
      this.items.set(key, { snapshot, owner, today: meta.today, matterId: meta.matterId });
    } else if (!keep) this.items.delete(key);
    this.syncGuard();
  }

  clear(key: string): void {
    if (this.items.delete(key)) this.syncGuard();
  }

  clearAll(): void {
    this.items.clear();
    this.syncGuard();
  }

  /** The Today composer of this person that holds a draft, if there is one. */
  findToday(owner: string | undefined): { key: string; meta: TodayMeta } | undefined {
    for (const [key, stored] of [...this.items]) {
      if (!key.startsWith("today:") || !stored.today) continue;
      if (this.entry(key, owner)) return { key, meta: stored.today };
    }
    return undefined;
  }

  /** The ids of the entries of a matter that have an edit draft of this person. */
  editedEventIds(matterId: string, owner: string | undefined): string[] {
    const found: string[] = [];
    for (const [key, stored] of [...this.items]) {
      if (key.startsWith("edit:") && stored.matterId === matterId && this.entry(key, owner)) {
        found.push(key.slice("edit:".length));
      }
    }
    return found;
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
    watchPerson(queryClient, store.watch.bind);
  }
  return store;
}
