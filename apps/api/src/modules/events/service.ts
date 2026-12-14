// Timeline read models, framework-free (SPEC §4.3, §5): the repo returns rows, these functions shape them. A timeline
// entry carries the rate snapshot taken at creation and its amount, round_half_up(minutes × rate / 60).
import {
  eventAmountCents,
  type Attachment,
  type EventKind,
  type EventLink,
  type EventSource,
  type LinkKind,
  type PersonKind,
  type TimelineEvent,
} from "@nomodesk/shared";
import { encodeTimelineCursor, type TimelineCursor } from "./cursor.js";

/** An event with its author, as the repo reads it. Times are `HH:mm`; `createdAtMicro` has six fractional digits. */
export interface TimelineEventRow {
  id: string;
  matterId: string;
  occurredOn: string;
  startTime: string | null;
  endTime: string | null;
  minutes: number;
  kind: EventKind;
  note: string | null;
  authorPersonId: string;
  authorName: string;
  authorInitials: string;
  authorKind: PersonKind;
  billable: boolean;
  rateCents: number;
  source: EventSource;
  sourceActionId: string | null;
  createdBy: string;
  createdAt: Date;
  createdAtMicro: string;
  updatedAt: Date;
}

export interface EventLinkRow {
  id: string;
  eventId: string;
  url: string;
  label: string | null;
  kind: LinkKind;
}

export interface AttachmentRow {
  id: string;
  eventId: string;
  matterId: string;
  clientId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  uploadedBy: string;
  createdAt: Date;
}

/** `HH:mm` of a Postgres `time` value (`HH:mm:ss`). */
export const hhmm = (value: string | null): string | null => (value === null ? null : value.slice(0, 5));

export function toTimelineEvent(
  row: TimelineEventRow,
  links: readonly EventLinkRow[] = [],
  attachments: readonly AttachmentRow[] = [],
): TimelineEvent {
  return {
    id: row.id,
    matterId: row.matterId,
    occurredOn: row.occurredOn,
    startTime: row.startTime,
    endTime: row.endTime,
    minutes: row.minutes,
    kind: row.kind,
    note: row.note ?? "",
    authorPersonId: row.authorPersonId,
    authorName: row.authorName,
    authorInitials: row.authorInitials,
    authorKind: row.authorKind,
    billable: row.billable,
    rateCents: row.rateCents,
    amountCents: eventAmountCents(row.minutes, row.rateCents),
    source: row.source,
    sourceActionId: row.sourceActionId,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    links: links.map((l): EventLink => ({ id: l.id, url: l.url, label: l.label, kind: l.kind })),
    attachments: attachments.map(
      (a): Attachment => ({
        id: a.id,
        eventId: a.eventId,
        matterId: a.matterId,
        clientId: a.clientId,
        fileName: a.fileName,
        mimeType: a.mimeType,
        sizeBytes: a.sizeBytes,
        sha256: a.sha256,
        uploadedBy: a.uploadedBy,
        createdAt: a.createdAt.toISOString(),
      }),
    ),
  };
}

function groupBy<T extends { eventId: string }>(rows: readonly T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const list = map.get(row.eventId);
    if (list) list.push(row);
    else map.set(row.eventId, [row]);
  }
  return map;
}

/**
 * One page of the timeline. `rows` were fetched with `limit + 1`: when there is one more than the page, the cursor is
 * the sort key of the last row shown.
 */
export function buildTimelinePage(
  rows: readonly TimelineEventRow[],
  links: readonly EventLinkRow[],
  attachments: readonly AttachmentRow[],
  limit: number,
): { events: TimelineEvent[]; nextCursor: string | null } {
  const shown = rows.slice(0, limit);
  const linksBy = groupBy(links);
  const filesBy = groupBy(attachments);
  const events = shown.map((row) => toTimelineEvent(row, linksBy.get(row.id) ?? [], filesBy.get(row.id) ?? []));
  const last = shown[shown.length - 1];
  const nextCursor =
    rows.length > limit && last
      ? encodeTimelineCursor({ on: last.occurredOn, time: last.startTime, at: last.createdAtMicro, id: last.id } satisfies TimelineCursor)
      : null;
  return { events, nextCursor };
}
