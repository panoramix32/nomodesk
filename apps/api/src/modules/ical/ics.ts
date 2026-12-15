// The iCalendar body of the per-user feed (SPEC §4.10, RFC 5545). A pure function: no database, no clock, no
// configuration read here. One all-day VEVENT per step: UID `<step id>@nomodesk`, DTSTAMP, DTSTART;VALUE=DATE (the civil
// due date of the Athens business calendar, never shifted by a time zone) and DTEND the next day, SUMMARY
// "‹Προθεσμία · ›‹step title› — ‹matter code›", DESCRIPTION with the step owner's name and URL of the matter page.
// Nothing else reaches the body: an IcsEvent has no field for a client, a note or a file, so none can leak through it.
//
// Text values are escaped (RFC 5545 §3.3.11: backslash, semicolon, comma, line breaks) and every content line is folded
// at 75 octets (§3.1), counting UTF-8 octets and never splitting a code point. Lines end in CRLF.
import { addDays } from "@nomodesk/shared";

/** One step of the feed. */
export interface IcsEvent {
  stepId: string;
  /** `YYYY-MM-DD`. */
  dueOn: string;
  title: string;
  isDeadline: boolean;
  matterId: string;
  matterCode: string;
  /** Full name of the step's owner. */
  ownerName: string;
}

export interface BuildIcsInput {
  events: IcsEvent[];
  /** The DTSTAMP of every event. */
  generatedAt: Date;
  /** PUBLIC_WEB_URL: the URL of each event is the matter page there. */
  webUrl: string;
}

export const ICS_LINE_OCTETS = 75;
export const UID_DOMAIN = "nomodesk";
export const DEADLINE_PREFIX = "Προθεσμία · ";
const CRLF = "\r\n";
const PRODID = "-//Nomodesk//Calendar feed//EL";

/** Control characters other than line breaks and tab: never valid in an iCalendar value (RFC 5545 §3.1 CONTROL). */
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
/** A UTF-16 surrogate without its pair: it has no UTF-8 encoding. */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/** A TEXT value (RFC 5545 §3.3.11): `\` `;` `,` escaped, every line break as `\n`, tab as a space, controls removed. */
export function escapeText(value: string): string {
  return value
    .replace(LONE_SURROGATE, "")
    .replace(CONTROL, "")
    .replace(/\t/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

/**
 * One content line folded at 75 octets (RFC 5545 §3.1): the first physical line holds at most 75 octets, each
 * continuation line a space and at most 74 more. Octets are counted in UTF-8 and a code point is never split.
 */
export function foldLine(line: string): string {
  if (Buffer.byteLength(line, "utf8") <= ICS_LINE_OCTETS) return line;
  const parts: string[] = [];
  let current = "";
  let octets = 0;
  let budget = ICS_LINE_OCTETS;
  for (const char of line) {
    const size = Buffer.byteLength(char, "utf8");
    if (octets + size > budget) {
      parts.push(current);
      current = "";
      octets = 0;
      budget = ICS_LINE_OCTETS - 1;
    }
    current += char;
    octets += size;
  }
  parts.push(current);
  return parts.join(`${CRLF} `);
}

/** `2026-12-16` → `20261216`. */
export function icsDate(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) throw new RangeError("icsDate expects YYYY-MM-DD");
  return isoDate.replace(/-/g, "");
}

/** A UTC DATE-TIME: `20261214T070000Z`. */
export function icsInstant(at: Date): string {
  return `${at.toISOString().slice(0, 19).replace(/[-:]/g, "")}Z`;
}

/** The SUMMARY text (unescaped): "‹Προθεσμία · ›‹step title› — ‹matter code›". */
export function eventSummary(event: Pick<IcsEvent, "title" | "isDeadline" | "matterCode">): string {
  return `${event.isDeadline ? DEADLINE_PREFIX : ""}${event.title} — ${event.matterCode}`;
}

/** The matter page of the web app. */
export function matterUrl(webUrl: string, matterId: string): string {
  return `${webUrl.replace(/\/+$/, "")}/matters/${encodeURIComponent(matterId)}`;
}

function eventLines(event: IcsEvent, stamp: string, webUrl: string): string[] {
  return [
    "BEGIN:VEVENT",
    `UID:${escapeText(event.stepId)}@${UID_DOMAIN}`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${icsDate(event.dueOn)}`,
    `DTEND;VALUE=DATE:${icsDate(addDays(event.dueOn, 1))}`,
    `SUMMARY:${escapeText(eventSummary(event))}`,
    `DESCRIPTION:${escapeText(event.ownerName)}`,
    `URL:${matterUrl(webUrl, event.matterId)}`,
    "TRANSP:TRANSPARENT",
    "END:VEVENT",
  ];
}

/** Events in a stable order: due date, then matter code, then step id. */
export function compareIcsEvents(a: IcsEvent, b: IcsEvent): number {
  if (a.dueOn !== b.dueOn) return a.dueOn < b.dueOn ? -1 : 1;
  if (a.matterCode !== b.matterCode) return a.matterCode < b.matterCode ? -1 : 1;
  if (a.stepId !== b.stepId) return a.stepId < b.stepId ? -1 : 1;
  return 0;
}

/** The whole VCALENDAR, CRLF line ends, folded; a valid calendar also without any event. */
export function buildIcs(input: BuildIcsInput): string {
  const stamp = icsInstant(input.generatedAt);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:${PRODID}`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Nomodesk",
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
    ...[...input.events].sort(compareIcsEvents).flatMap((event) => eventLines(event, stamp, input.webUrl)),
    "END:VCALENDAR",
  ];
  return lines.map(foldLine).join(CRLF) + CRLF;
}
