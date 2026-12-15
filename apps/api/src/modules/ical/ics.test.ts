import { describe, expect, it } from "vitest";
import {
  buildIcs, compareIcsEvents, escapeText, eventSummary, foldLine, icsDate, icsInstant, matterUrl, type IcsEvent,
} from "./ics.js";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const STAMP = new Date("2026-12-14T07:00:00.000Z");
const WEB = "https://web.example.test";

function event(n: number, overrides: Partial<IcsEvent> = {}): IcsEvent {
  return {
    stepId: uuid(n), dueOn: "2026-12-16", title: `Βήμα ${n}`, isDeadline: false, matterId: uuid(900 + n),
    matterCode: "Φ-2026/049", ownerName: "Μαρία Θεοδωρίδου", ...overrides,
  };
}

/** RFC 5545 unfolding and the TEXT unescaping, as a calendar client reads the body. */
const unfold = (text: string) => text.replace(/\r\n[ \t]/g, "");
const unescape = (value: string) => value.replace(/\\([nN,;\\])/g, (_m, ch: string) => (ch === "n" || ch === "N" ? "\n" : ch));
const propsOf = (text: string, name: string) =>
  unfold(text).split("\r\n").filter((l) => l.startsWith(`${name}:`) || l.startsWith(`${name};`));

describe("escapeText", () => {
  it("escapes backslash, semicolon and comma, and writes every line break as \\n", () => {
    expect(escapeText("a\\b;c,d")).toBe("a\\\\b\\;c\\,d");
    expect(escapeText("one\r\ntwo\nthree\rfour")).toBe("one\\ntwo\\nthree\\nfour");
  });

  it("escapes the backslash first, so an escaped character is never escaped twice", () => {
    expect(escapeText("\\,")).toBe("\\\\\\,");
    expect(unescape(escapeText("x\\,y;\\n"))).toBe("x\\,y;\\n");
  });

  it("drops control characters and lone surrogates and turns a tab into a space", () => {
    expect(escapeText("a\u0000b\u0007c\u007Fd\te")).toBe("abcd e");
    expect(escapeText("x\uD800y\uDC00z")).toBe("xyz");
    expect(escapeText("emoji 😀 stays")).toBe("emoji 😀 stays");
  });
});

describe("foldLine", () => {
  it("leaves a line of at most 75 octets alone", () => {
    const line = "S".repeat(75);
    expect(foldLine(line)).toBe(line);
  });

  it("folds at 75 octets, continuation lines starting with a space and holding at most 74 more", () => {
    const folded = foldLine("A".repeat(200));
    const lines = folded.split("\r\n");
    expect(lines[0]).toHaveLength(75);
    for (const line of lines.slice(1)) {
      expect(line.startsWith(" ")).toBe(true);
      expect(Buffer.byteLength(line, "utf8")).toBeLessThanOrEqual(75);
    }
    expect(unfold(folded)).toBe("A".repeat(200));
  });

  it("counts UTF-8 octets and never splits a Greek letter or an emoji", () => {
    const text = `SUMMARY:${"Προθεσμία 😀 ".repeat(12)}`;
    const folded = foldLine(text);
    for (const line of folded.split("\r\n")) {
      expect(Buffer.byteLength(line, "utf8")).toBeLessThanOrEqual(75);
      expect(Buffer.from(line, "utf8").toString("utf8")).toBe(line);
      expect(line).not.toMatch(/[\uD800-\uDBFF]$/);
    }
    expect(unfold(folded)).toBe(text);
  });
});

describe("formats", () => {
  it("writes a civil date without separators and an instant in UTC", () => {
    expect(icsDate("2026-12-16")).toBe("20261216");
    expect(() => icsDate("16/12/2026")).toThrow(RangeError);
    expect(icsInstant(new Date("2026-12-14T09:05:07+02:00"))).toBe("20261214T070507Z");
  });

  it("prefixes a deadline summary and ends every summary with the matter code", () => {
    expect(eventSummary({ title: "Κατάθεση", isDeadline: true, matterCode: "Φ-2026/049" })).toBe("Προθεσμία · Κατάθεση — Φ-2026/049");
    expect(eventSummary({ title: "Κλήση", isDeadline: false, matterCode: "Φ-2026/041" })).toBe("Κλήση — Φ-2026/041");
  });

  it("builds the matter page URL with or without a trailing slash on the web URL", () => {
    expect(matterUrl(`${WEB}/`, uuid(1))).toBe(`${WEB}/matters/${uuid(1)}`);
    expect(matterUrl(WEB, uuid(1))).toBe(`${WEB}/matters/${uuid(1)}`);
  });

  it("orders events by due date, then matter code, then step id", () => {
    const list = [event(3, { dueOn: "2026-12-20" }), event(2, { matterCode: "Φ-2026/050" }), event(1)];
    expect([...list].sort(compareIcsEvents).map((e) => e.stepId)).toEqual([uuid(1), uuid(2), uuid(3)]);
  });
});

describe("buildIcs", () => {
  it("is a valid VCALENDAR without any event", () => {
    const text = buildIcs({ events: [], generatedAt: STAMP, webUrl: WEB });
    expect(text.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(text.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(text).toMatch(/\r\nPRODID:[^\r\n]+\r\n/);
    expect(text).not.toContain("BEGIN:VEVENT");
    expect(text.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
  });

  it("writes one all-day event per step with a stable UID, DTSTAMP, the next day as DTEND, the owner and the matter URL", () => {
    const text = buildIcs({ events: [event(1, { isDeadline: true, title: "Κατάθεση" })], generatedAt: STAMP, webUrl: WEB });
    expect(unfold(text)).toContain(
      [
        "BEGIN:VEVENT",
        `UID:${uuid(1)}@nomodesk`,
        "DTSTAMP:20261214T070000Z",
        "DTSTART;VALUE=DATE:20261216",
        "DTEND;VALUE=DATE:20261217",
        "SUMMARY:Προθεσμία · Κατάθεση — Φ-2026/049",
        "DESCRIPTION:Μαρία Θεοδωρίδου",
        `URL:${WEB}/matters/${uuid(901)}`,
        "TRANSP:TRANSPARENT",
        "END:VEVENT",
      ].join("\r\n"),
    );
    expect(buildIcs({ events: [event(1, { isDeadline: true, title: "Κατάθεση" })], generatedAt: STAMP, webUrl: WEB })).toBe(text);
  });

  it("rolls DTEND over the end of a month and a year", () => {
    const text = buildIcs({ events: [event(1, { dueOn: "2026-12-31" })], generatedAt: STAMP, webUrl: WEB });
    expect(unfold(text)).toContain("DTEND;VALUE=DATE:20270101");
  });

  it("keeps a hostile step title inside one SUMMARY: escaped, folded by octets and read back unchanged", () => {
    const title = `Σύνταξη, κατάθεση; ελέγχος\\αντίγραφο\nBEGIN:VEVENT\r\nDESCRIPTION:x 😀 ${"ΑΒΓΔ".repeat(20)}`;
    const text = buildIcs({ events: [event(1, { title })], generatedAt: STAMP, webUrl: WEB });
    for (const line of text.split("\r\n")) expect(Buffer.byteLength(line, "utf8")).toBeLessThanOrEqual(75);
    expect(text.split("\r\n").filter((l) => l === "BEGIN:VEVENT")).toHaveLength(1);
    const summaries = propsOf(text, "SUMMARY");
    expect(summaries).toHaveLength(1);
    expect(unescape((summaries[0] as string).slice("SUMMARY:".length))).toBe(`${title.replace(/\r\n/g, "\n")} — Φ-2026/049`);
    expect(propsOf(text, "DESCRIPTION")).toEqual(["DESCRIPTION:Μαρία Θεοδωρίδου"]);
  });
});
