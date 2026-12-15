"use client";
// A save whose answer never arrived (the network dropped, or the server answered with an error after it may have
// committed) has an unknown outcome: the entry may exist. Sending it again blindly would be a second billable entry, so
// the composer looks for the entry it tried to write. The match is by id only: the ids of the matter's entries are read
// before the save is sent, and an entry with the same author, day and text whose id is not among them is the one. No clock
// takes part. When the list before the save could not be read, the check is said to be impossible instead of guessed.
import type { TimelineEvent } from "@nomodesk/shared";
import type { QueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { flattenTimeline, timelineQueryKey, type TimelinePages } from "@/features/matter/queries";
import { describeProblem } from "@/lib/problems";
import { invalidateAfterEventWrite } from "./invalidate";

/** A failure that says nothing certain about the server: no answer at all (status 0) or a server-side error (5xx). */
export function isUnknownOutcome(error: unknown): boolean {
  const { status } = describeProblem(error);
  return status === 0 || status >= 500;
}

/** What was sent: the fields that make two entries "the same one". */
export interface SentEntry {
  authorPersonId: string;
  occurredOn: string;
  note: string;
}

/** The entry among `events` that is the one that was sent: same author, day and text, and not there before the save. */
export function findSavedCopy(
  events: readonly TimelineEvent[],
  sent: SentEntry,
  known: ReadonlySet<string>,
): TimelineEvent | undefined {
  return events.find(
    (event) =>
      !known.has(event.id) &&
      event.authorPersonId === sent.authorPersonId &&
      event.occurredOn === sent.occurredOn &&
      event.note.trim() === sent.note.trim(),
  );
}

/** How long the read of the list before a save may take: a slow read is not worth keeping the user waiting. */
const SNAPSHOT_WAIT_MS = 3000;

/**
 * The ids of the matter's entries just before a save is sent: the cached timeline when there is one, otherwise one read
 * of the newest page (bounded). Null when neither is available.
 */
export async function snapshotBeforeSave(queryClient: QueryClient, matterId: string): Promise<string[] | null> {
  const cached = queryClient.getQueryData<TimelinePages>(timelineQueryKey(matterId));
  if (cached) return flattenTimeline(cached).map((event) => event.id);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const giveUp = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), SNAPSHOT_WAIT_MS);
  });
  const read = api
    .request("timeline", { params: { matterId }, query: {} })
    .then((page) => page.events.map((event) => event.id))
    .catch(() => null);
  try {
    return await Promise.race([read, giveUp]);
  } finally {
    clearTimeout(timer);
  }
}

export type Outcome =
  { status: "found"; event: TimelineEvent } | { status: "none" } | { status: "unreadable" } | { status: "uncheckable" };

/**
 * Reads the newest entries of the matter (and makes every screen that shows the timeline or today's log read again),
 * then looks for the entry that was sent.
 */
export async function lookForSavedEntry(
  queryClient: QueryClient,
  matterId: string,
  sent: SentEntry,
  known: readonly string[] | null,
): Promise<Outcome> {
  void invalidateAfterEventWrite(queryClient, matterId);
  if (!known) return { status: "uncheckable" };
  try {
    const page = await api.request("timeline", { params: { matterId }, query: {} });
    const event = findSavedCopy(page.events, sent, new Set(known));
    return event ? { status: "found", event } : { status: "none" };
  } catch {
    return { status: "unreadable" };
  }
}
