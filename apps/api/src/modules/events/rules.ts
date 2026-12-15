// Rules of writing a timeline entry, framework-free (SPEC §4.3, §4.6, §6.1): who may change an entry, how the times
// become minutes, how links are stored, and how an edit is turned into a patch. Nothing here touches the database.
import { inferLinkKind, minutesBetween, PROBLEM_CODES } from "@nomodesk/shared";
import { problem, type AppError } from "../../lib/problem.js";
import type { AuthContext } from "../../lib/types.js";
import type { EventPatch, EventWriteRow, NewLink } from "./repo.js";

/** Problem codes of this module that the shared contract does not list. */
export const EVENT_PROBLEMS = {
  /** `completeActionId` names a step that is already done. */
  stepDone: "action.done",
  /** `completeActionId` names a step of another matter. */
  stepOtherMatter: "event.step-other-matter",
  /** Editing the date would collide with the quick entry of the same step, author and day. */
  quickConflict: "event.quick-conflict",
} as const;

/** A 400 naming one field, as the validation answer does (path and code, never the value). */
export function invalidField(path: string, code: string): AppError {
  return problem(400, PROBLEM_CODES.validation, { errors: [{ path, code }] });
}

/** SPEC §6.1: an entry is edited or deleted by the user who created it or by an admin. */
export function canModifyEvent(auth: Pick<AuthContext, "personId" | "isAdmin">, event: Pick<EventWriteRow, "createdBy">): boolean {
  return auth.isAdmin || event.createdBy === auth.personId;
}

/**
 * The times of an entry after an edit. A key absent from the patch keeps the stored value; both times or neither, and
 * the range is 1 to 1 440 minutes (SPEC §4.3). Throws 400 naming `startTime` or `endTime`.
 */
export function mergeTimes(
  stored: { startTime: string | null; endTime: string | null },
  patch: { startTime?: string | null | undefined; endTime?: string | null | undefined },
): { startTime: string | null; endTime: string | null } {
  const startTime = patch.startTime === undefined ? stored.startTime : patch.startTime;
  const endTime = patch.endTime === undefined ? stored.endTime : patch.endTime;
  if (startTime !== null && endTime === null) throw invalidField("endTime", "time.end-required");
  if (startTime === null && endTime !== null) throw invalidField("startTime", "time.start-required");
  if (startTime !== null && endTime !== null) {
    const minutes = minutesBetween(startTime, endTime);
    if (minutes < 1) throw invalidField("endTime", "time.end-before-start");
    if (minutes > 1440) throw invalidField("endTime", "time.too-long");
  }
  return { startTime, endTime };
}

/** Minutes of an entry: the range of its times, or 0 without times. */
export function minutesOf(startTime: string | null, endTime: string | null): number {
  return startTime !== null && endTime !== null ? minutesBetween(startTime, endTime) : 0;
}

/** Links as stored: the kind is inferred from the URL, a blank label is no label. */
/** A link as the schema delivers it (the bare-URL shorthand is already turned into an object). */
export interface LinkValue {
  url: string;
  label?: string | null | undefined;
}

export function toNewLinks(inputs: readonly LinkValue[]): NewLink[] {
  return inputs.map((l) => {
    const label = l.label === undefined || l.label === null ? "" : l.label.trim();
    return { url: l.url, label: label === "" ? null : label, kind: inferLinkKind(l.url) };
  });
}

/** What an edit asks for, after the schema (an absent key is `undefined`). */
export interface EditInput {
  occurredOn?: string | undefined;
  startTime?: string | null | undefined;
  endTime?: string | null | undefined;
  kind?: EventPatch["kind"] | undefined;
  note?: string | undefined;
  billable?: boolean | undefined;
  rateCents?: number | undefined;
  links?: LinkValue[] | undefined;
}

export interface BuiltPatch {
  patch: EventPatch;
  /** Names of the fields that change (audit `meta.fields`: names only, never values). */
  fields: string[];
}

/**
 * Turns an edit into a patch. The rate snapshot is never recomputed: it changes only when an admin sends
 * `rateCents`. An entry by an external associate stays non-billable at rate 0 whatever is sent (SPEC §4.3). Clearing
 * the times of a composer entry zeroes its minutes; a quick entry keeps the minutes its clicks added.
 */
export function buildPatch(
  event: Pick<EventWriteRow, "startTime" | "endTime" | "minutes" | "source">,
  input: EditInput,
  authorIsExternal: boolean,
): BuiltPatch {
  const patch: EventPatch = {};
  const fields: string[] = [];
  if (input.occurredOn !== undefined) {
    patch.occurredOn = input.occurredOn;
    fields.push("occurredOn");
  }
  if (input.startTime !== undefined || input.endTime !== undefined) {
    const times = mergeTimes(event, input);
    patch.startTime = times.startTime;
    patch.endTime = times.endTime;
    if (input.startTime !== undefined) fields.push("startTime");
    if (input.endTime !== undefined) fields.push("endTime");
    if (times.startTime !== null) patch.minutes = minutesOf(times.startTime, times.endTime);
    else if (event.source !== "quick") patch.minutes = 0;
    if (patch.minutes !== undefined && patch.minutes !== event.minutes) fields.push("minutes");
  }
  if (input.kind !== undefined) {
    patch.kind = input.kind;
    fields.push("kind");
  }
  if (input.note !== undefined) {
    patch.note = input.note;
    fields.push("note");
  }
  if (input.billable !== undefined) {
    patch.billable = authorIsExternal ? false : input.billable;
    fields.push("billable");
  }
  if (input.rateCents !== undefined) {
    patch.rateCents = authorIsExternal ? 0 : input.rateCents;
    fields.push("rateCents");
  }
  if (input.links !== undefined) fields.push("links");
  return { patch, fields };
}
