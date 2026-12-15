"use client";
// A save whose answer never arrived (the network dropped, or the server answered with an error after it may have
// committed) has an unknown outcome: the entry may exist. Sending it again blindly would be a second billable entry, so
// the composer reads the timeline first and looks for the entry it tried to write.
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

/**
 * How far back an entry counts as "just written" when the timeline was not loaded before the save (so there is no list
 * of what was already there). A technical recency check on the entry's own creation time, never a business date.
 */
export const RECENT_MS = 10 * 60 * 1000;

/**
 * The entry among `events` that is the one that was sent: same author, same date, same text, and not there before the
 * save (its id is not among `known`; without a list of known ids, it was created in the last RECENT_MS).
 */
export function findSavedCopy(
  events: readonly TimelineEvent[],
  sent: SentEntry,
  known: ReadonlySet<string> | null,
  startedAt: number,
): TimelineEvent | undefined {
  return events.find((event) => {
    if (event.authorPersonId !== sent.authorPersonId) return false;
    if (event.occurredOn !== sent.occurredOn) return false;
    if (event.note.trim() !== sent.note.trim()) return false;
    if (known) return !known.has(event.id);
    return Date.parse(event.createdAt) >= startedAt - RECENT_MS;
  });
}

/** What is known just before a save is sent: the entries the timeline held, and the moment (technical recency only). */
export function snapshotBeforeSave(queryClient: QueryClient, matterId: string) {
  return { known: knownEventIds(queryClient, matterId), startedAt: Date.now() };
}

/** The ids of the entries the timeline cache holds now, or null when it holds nothing. */
export function knownEventIds(queryClient: QueryClient, matterId: string): Set<string> | null {
  const data = queryClient.getQueryData<TimelinePages>(timelineQueryKey(matterId));
  return data ? new Set(flattenTimeline(data).map((event) => event.id)) : null;
}

export type Outcome = { status: "found"; event: TimelineEvent } | { status: "none" } | { status: "unreadable" };

/**
 * Reads the newest entries of the matter (and makes every screen that shows the timeline or today's log read again),
 * then looks for the entry that was sent.
 */
export async function lookForSavedEntry(
  queryClient: QueryClient,
  matterId: string,
  sent: SentEntry,
  known: ReadonlySet<string> | null,
  startedAt: number,
): Promise<Outcome> {
  void invalidateAfterEventWrite(queryClient, matterId);
  try {
    const page = await api.request("timeline", { params: { matterId }, query: {} });
    const event = findSavedCopy(page.events, sent, known, startedAt);
    return event ? { status: "found", event } : { status: "none" };
  } catch {
    return { status: "unreadable" };
  }
}
