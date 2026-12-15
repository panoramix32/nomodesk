// The rules of the entry form, with no React in them: what a draft must hold before it is sent, the request it turns
// into, which files are worth sending, and whether leaving would lose something. Dates come in as ISO strings from the
// date field; nothing here reads the system clock.
import {
  ATTACHMENT_LIMITS,
  FIELD_LIMITS,
  isAllowedLinkUrl,
  minutesBetween,
  type CreateEventRequest,
  type EventKind,
  type TimelineEvent,
  type UpdateEventRequest,
} from "@nomodesk/shared";
import { sameLinkList, toRequestLinks } from "./links";

export interface EntryDraft {
  note: string;
  /** ISO date, or "" when the field is empty or not a date. */
  date: string;
  /** The text typed into the date field (an empty text says "nothing written", a non-empty one with no date "not a date"). */
  dateText: string;
  from: string;
  to: string;
  kind: EventKind;
  billable: boolean;
  link: string;
}

export interface NextStepDraft {
  title: string;
  ownerPersonId: string;
  /** ISO date, or "". */
  date: string;
  dateText: string;
  isDeadline: boolean;
}

export type EntryErrorKey =
  | "noteRequired"
  | "noteTooLong"
  | "dateRequired"
  | "timeInvalid"
  | "timeBothRequired"
  | "timeOrder"
  | "linkInvalid"
  | "nextDateRequired"
  | "nextTitleTooLong";

export interface EntryErrors {
  note?: EntryErrorKey;
  date?: EntryErrorKey;
  from?: EntryErrorKey;
  to?: EntryErrorKey;
  link?: EntryErrorKey;
  nextTitle?: EntryErrorKey;
  nextDate?: EntryErrorKey;
}

const TIME_INPUT = /^(\d{1,2})[:.](\d{2})$/;

/** `10:15`, `9:05` or `10.15` to `HH:mm`; null for anything else (and for 24:00 and 10:75). */
export function parseTimeInput(text: string): string | null {
  const match = TIME_INPUT.exec(text.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/** An address the link field may send: `http` or `https`, a host, no spaces, at most 2 048 characters. */
export function isHttpLink(text: string): boolean {
  if (!isAllowedLinkUrl(text)) return false;
  try {
    const protocol = new URL(text).protocol;
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

export interface ValidEntry {
  note: string;
  occurredOn: string;
  startTime: string | null;
  endTime: string | null;
  kind: EventKind;
  billable: boolean;
  link: string | null;
}

export type EntryCheck = { ok: true; value: ValidEntry } | { ok: false; errors: EntryErrors };

/** The checks the server repeats, done first so the user sees them beside the field. `withLink` is false while editing. */
export function checkEntry(draft: EntryDraft, options: { withLink: boolean }): EntryCheck {
  const errors: EntryErrors = {};
  const note = draft.note.trim();
  if (note === "") errors.note = "noteRequired";
  else if (note.length > FIELD_LIMITS.eventNote) errors.note = "noteTooLong";
  if (draft.date === "") errors.date = "dateRequired";

  const fromText = draft.from.trim();
  const toText = draft.to.trim();
  const from = fromText === "" ? null : parseTimeInput(fromText);
  const to = toText === "" ? null : parseTimeInput(toText);
  if (fromText !== "" && from === null) errors.from = "timeInvalid";
  if (toText !== "" && to === null) errors.to = "timeInvalid";
  if (!errors.from && !errors.to) {
    if (from !== null && to === null) errors.to = "timeBothRequired";
    else if (from === null && to !== null) errors.from = "timeBothRequired";
    else if (from !== null && to !== null && minutesBetween(from, to) < 1) errors.to = "timeOrder";
  }

  const link = options.withLink ? draft.link.trim() : "";
  if (link !== "" && !isHttpLink(link)) errors.link = "linkInvalid";

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      note,
      occurredOn: draft.date,
      startTime: from,
      endTime: to,
      kind: draft.kind,
      billable: draft.billable,
      link: link === "" ? null : link,
    },
  };
}

export type NextStepCheck =
  | { ok: true; value: { title: string; ownerPersonId: string; dueOn: string; isDeadline: boolean } | null }
  | { ok: false; errors: Pick<EntryErrors, "nextTitle" | "nextDate"> };

/** A next step is optional: without a title there is none. With a title it needs an owner and a date. */
export function checkNextStep(draft: NextStepDraft): NextStepCheck {
  const title = draft.title.trim();
  if (title === "") return { ok: true, value: null };
  const errors: Pick<EntryErrors, "nextTitle" | "nextDate"> = {};
  if (title.length > FIELD_LIMITS.stepTitle) errors.nextTitle = "nextTitleTooLong";
  if (draft.date === "") errors.nextDate = "nextDateRequired";
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: { title, ownerPersonId: draft.ownerPersonId, dueOn: draft.date, isDeadline: draft.isDeadline },
  };
}

export interface CreateExtras {
  /** Sent only when the author is not the signed-in person (the server's default). */
  authorPersonId?: string | undefined;
  nextStep: { title: string; ownerPersonId: string; dueOn: string; isDeadline: boolean } | null;
  completeActionId?: string | undefined;
}

/** The body of `POST /matters/:id/events`. Optional parts are left out, never sent empty. */
export function buildCreateRequest(entry: ValidEntry, extras: CreateExtras): CreateEventRequest {
  const body: CreateEventRequest = {
    occurredOn: entry.occurredOn,
    kind: entry.kind,
    note: entry.note,
    billable: entry.billable,
  };
  if (entry.startTime && entry.endTime) {
    body.startTime = entry.startTime;
    body.endTime = entry.endTime;
  }
  if (entry.link) body.links = [entry.link];
  if (extras.authorPersonId) body.authorPersonId = extras.authorPersonId;
  if (extras.nextStep) body.nextStep = { ...extras.nextStep };
  if (extras.completeActionId) body.completeActionId = extras.completeActionId;
  return body;
}

/**
 * The body of `PATCH /events/:id`: the form's fields. The author and the rate are not touched. `links` is the whole ordered
 * list and is sent only when the caller passes one (the form passes it only for a changed list); without it the server
 * leaves the links as they are.
 */
export function buildUpdateRequest(entry: ValidEntry, links?: readonly { url: string; label?: string | null }[]): UpdateEventRequest {
  const body: UpdateEventRequest = {
    occurredOn: entry.occurredOn,
    kind: entry.kind,
    note: entry.note,
    billable: entry.billable,
    startTime: entry.startTime,
    endTime: entry.endTime,
  };
  if (links) body.links = toRequestLinks(links);
  return body;
}

/** Whether the stored entry already holds everything `request` asked for (the check after a save whose answer was lost). */
export function entryMatchesRequest(event: TimelineEvent, request: UpdateEventRequest): boolean {
  if (request.occurredOn !== undefined && request.occurredOn !== event.occurredOn) return false;
  if (request.kind !== undefined && request.kind !== event.kind) return false;
  if (request.note !== undefined && request.note !== event.note) return false;
  if (request.billable !== undefined && request.billable !== event.billable) return false;
  if (request.startTime !== undefined && request.startTime !== event.startTime) return false;
  if (request.endTime !== undefined && request.endTime !== event.endTime) return false;
  if (request.links !== undefined) {
    const wanted = request.links.map((link) => (typeof link === "string" ? { url: link, label: null } : link));
    if (!sameLinkList(wanted, event.links)) return false;
  }
  return true;
}

/** Something was written that leaving would lose (a changed date, kind or tick alone is not worth asking about). */
export function hasContent(draft: EntryDraft, next: NextStepDraft | null, fileCount: number): boolean {
  return (
    draft.note.trim() !== "" ||
    draft.from.trim() !== "" ||
    draft.to.trim() !== "" ||
    draft.link.trim() !== "" ||
    (next?.title.trim() ?? "") !== "" ||
    fileCount > 0
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Files

export const ALLOWED_EXTENSIONS = [
  "pdf",
  "jpg",
  "jpeg",
  "png",
  "docx",
  "xlsx",
  "pptx",
  "doc",
  "xls",
  "ppt",
  "msg",
  "txt",
  "eml",
] as const;

/** The `accept` attribute of the file input: the extensions the server accepts (it decides by the bytes, not the name). */
export const FILE_ACCEPT = ALLOWED_EXTENSIONS.map((extension) => `.${extension}`).join(",");

export const MAX_FILE_MB = ATTACHMENT_LIMITS.maxBytes / (1024 * 1024);
export const MAX_FILES = ATTACHMENT_LIMITS.perEvent;

export type FileRefusal = "type" | "tooLarge";

/** Why a chosen file is not sent, or null. The server checks again; this only spares the wait. */
export function refuseFile(file: { name: string; size: number }): FileRefusal | null {
  const dot = file.name.lastIndexOf(".");
  const extension = dot < 0 ? "" : file.name.slice(dot + 1).toLowerCase();
  if (!(ALLOWED_EXTENSIONS as readonly string[]).includes(extension)) return "type";
  if (file.size > ATTACHMENT_LIMITS.maxBytes) return "tooLarge";
  return null;
}

/** "340 KB", "2,4 MB": the size of a chosen file as the list shows it. */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}
