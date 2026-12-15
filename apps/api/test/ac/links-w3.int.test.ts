// Wave 3 acceptance test of the order of an entry's links (SPEC §3 migration 0001, §4.6, ADR-26): a PATCH with links
// replaces the list in the order sent, the order survives in the timeline and in the stored positions, one audit row names
// the field, and a PATCH without links leaves the list alone. Rows are written through the API; the positions are read with SQL.
import { afterEach, describe, expect, it } from "vitest";
import type { TestApp } from "../helpers/index.js";
import { sql, createMatterWorld } from "../helpers/ac/office.js";
import { body, call, officeWorld, TODAY } from "../helpers/ac/wave2.js";

let app: TestApp | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

const L1 = { url: "https://example.test/l1", label: "Πρώτος" };
const L2 = { url: "https://example.test/l2", label: "Δεύτερος" };
const L3 = { url: "https://example.test/l3", label: "Τρίτος" };
const L4 = { url: "https://example.test/l4", label: "Τέταρτος" };

interface EventBody {
  id: string;
  note: string;
  links: Array<{ url: string; label: string | null }>;
}

/** The stored (url, position) pairs of an entry, or null while the position column does not exist. */
async function storedLinks(eventId: string): Promise<Array<{ url: string; position: number }> | null> {
  const column = await sql<{ n: string }>(
    `select count(*)::text as n from information_schema.columns where table_schema = current_schema() and table_name = 'event_links' and column_name = 'position'`,
  );
  if (Number(column[0]?.n ?? 0) === 0) return null;
  return sql<{ url: string; position: number }>(`select url, position from event_links where event_id = $1 order by position`, [eventId]);
}

describe("AC-LINK-3: the order of the links of an entry", () => {
  it("AC-LINK-3: a PATCH with the links L3, L1 and a new L4 lists them in that order in the answer and the timeline, stores the positions 0, 1, 2 and drops L2 with one audit row naming links, and a PATCH of the note alone leaves the order", async () => {
    const world = await officeWorld();
    app = world.app;
    const { matterId } = await createMatterWorld(world.office);

    const created = await call(app, "mt", "POST", `/matters/${matterId}/events`, {
      occurredOn: TODAY, kind: "note", note: "Σημείωση με συνδέσμους", billable: true, links: [L1, L2, L3],
    });
    expect(created.statusCode).toBe(201);
    const eventId = body<{ event: EventBody }>(created).event.id;
    expect(body<{ event: EventBody }>(created).event.links.map((l) => l.url), "the order of creation").toEqual([L1.url, L2.url, L3.url]);

    world.app.recordedAudit!.clear();
    const patched = await call(app, "mt", "PATCH", `/events/${eventId}`, { links: [L3, L1, L4] });
    expect(patched.statusCode).toBe(200);
    const wanted = [L3.url, L1.url, L4.url];
    expect(body<EventBody>(patched).links.map((l) => l.url), "the answer").toEqual(wanted);

    const rows = world.app.recordedAudit!.entries;
    expect(rows, "one audit row").toHaveLength(1);
    expect(rows[0]).toMatchObject({ action: "update", entityId: eventId });
    expect(rows[0]?.meta?.fields, "the row names the field links").toContain("links");

    const timeline = body<{ events: EventBody[] }>(await call(app, "mt", "GET", `/matters/${matterId}/events`));
    expect(timeline.events.find((e) => e.id === eventId)?.links.map((l) => l.url), "the next timeline page").toEqual(wanted);
    expect(await storedLinks(eventId), "the stored positions").toEqual(wanted.map((url, position) => ({ url, position })));

    const noteOnly = await call(app, "mt", "PATCH", `/events/${eventId}`, { note: "Νέα σημείωση χωρίς αλλαγή συνδέσμων" });
    expect(noteOnly.statusCode).toBe(200);
    expect(body<EventBody>(noteOnly).links.map((l) => l.url), "the answer of the note PATCH").toEqual(wanted);
    expect(await storedLinks(eventId), "the stored positions after the note PATCH").toEqual(wanted.map((url, position) => ({ url, position })));
  });
});
