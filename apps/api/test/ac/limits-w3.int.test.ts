// Wave 3 acceptance test of the free-text rule on the write routes (SPEC §5.2, ADR-31): a control character in a note, a
// step title or a matter title is a 400 that names the field, never a 500, changes nothing and leaves no trace of the text
// in the logs. A small SQL office; the logs of the app are captured at level info.
import { afterEach, describe, expect, it } from "vitest";
import type { TestApp } from "../helpers/index.js";
import { captureLogs } from "../helpers/index.js";
import { count, createMatterWorld, insertStep, sql } from "../helpers/ac/office.js";
import { call, errorPaths, insertEventRow, officeWorld, problemOf } from "../helpers/ac/wave2.js";

let app: TestApp | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

const MARKER = "qzx-lim3-private-text";
const MARKER_GREEK = "ιδιωτικό-κείμενο-lim3";

describe("AC-LIM-3: a control character in free text", () => {
  it("AC-LIM-3: a note with U+0000, a step title with U+0000, a matter title with U+0000 and an edited note with U+0001 each answer 400 validation.failed naming the field, change no row and leave no trace in the logs", async () => {
    const logs = captureLogs();
    const world = await officeWorld({ logStream: logs.stream, config: { LOG_LEVEL: "debug" } });
    app = world.app;
    const { matterId } = await createMatterWorld(world.office);
    const eventId = await insertEventRow(world.office.practiceId, { matterId, authorId: world.mt.id, note: "Αρχική σημείωση" });
    await insertStep(world.office.practiceId, { matterId, ownerPersonId: world.mt.id, title: "Ανοιχτό βήμα", dueOn: "2026-12-20" });

    const snapshot = async () => ({
      events: await sql(`select id, note from events order by id`),
      steps: await sql(`select id, title from actions order by id`),
      matters: await sql(`select id, title from matters order by id`),
    });
    const before = await snapshot();
    const cases = [
      { name: "an entry with a NUL in the note", method: "POST" as const, url: `/matters/${matterId}/events`, field: "note",
        payload: { occurredOn: "2026-12-14", kind: "note", note: `${MARKER}\u0000${MARKER_GREEK}`, billable: true } },
      { name: "a standalone step with a NUL in the title", method: "POST" as const, url: `/matters/${matterId}/actions`, field: "title",
        payload: { title: `${MARKER}\u0000${MARKER_GREEK}`, ownerPersonId: world.mt.id, dueOn: "2026-12-22", isDeadline: false } },
      { name: "a matter title with a NUL", method: "PATCH" as const, url: `/matters/${matterId}`, field: "title",
        payload: { title: `${MARKER}\u0000${MARKER_GREEK}` } },
      { name: "an edited note with U+0001", method: "PATCH" as const, url: `/events/${eventId}`, field: "note",
        payload: { note: `${MARKER}\u0001${MARKER_GREEK}` } },
    ];
    for (const c of cases) {
      const res = await call(app, "mt", c.method, c.url, c.payload);
      expect(res.statusCode, c.name).toBe(400);
      expect(problemOf(res).code, c.name).toBe("validation.failed");
      expect(errorPaths(res), `${c.name}: the error names the field`).toContain(c.field);
      expect(res.body, `${c.name}: the answer does not echo the text`).not.toContain(MARKER);
    }
    expect(await snapshot(), "no row added or changed").toEqual(before);
    expect(await count("events"), "one entry").toBe(1);

    expect(logs.lines().length, "the requests were logged").toBeGreaterThan(0);
    const text = logs.text();
    for (const term of [MARKER, MARKER_GREEK, encodeURIComponent(MARKER_GREEK), JSON.stringify(MARKER_GREEK).slice(1, -1)]) {
      expect(text, `the logs must not contain ${JSON.stringify(term)}`).not.toContain(term);
    }
  });
});
