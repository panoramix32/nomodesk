// Wave 2 acceptance tests of writing to the timeline (SPEC §4.3, §4.6, §5, §5.2, §6.1, §8): posting, validating, editing
// and deleting entries, rate snapshots, links, the next step and "mark done" in one transaction, external authors and
// archived matters. Rows the tests need are written with SQL; callers are fake sessions chosen by header.
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import type { TestApp } from "../helpers/index.js";
import { count, createMatterWorld, insertMatter, insertStep, matterByCode, sql } from "../helpers/ac/office.js";
import { MemoryStore } from "../helpers/ac/store.js";
import { multipartUpload, pdfBytes } from "../helpers/ac/files.js";
import {
  body, call, errorPaths, insertAttachmentRow, insertChain, insertChainStep, insertEventRow, officeWorld,
  postMultipart, problemOf, seededWorld, SEEDED_NAMES, stepIdByTitle, TODAY,
} from "../helpers/ac/wave2.js";

let app: TestApp | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

const entry = (over: Record<string, unknown> = {}) => ({ occurredOn: TODAY, kind: "note", note: "Σημείωση δοκιμής", billable: true, ...over });

interface EventBody {
  id: string;
  occurredOn: string;
  startTime: string | null;
  endTime: string | null;
  minutes: number;
  kind: string;
  note: string;
  authorPersonId: string;
  authorName: string;
  billable: boolean;
  rateCents: number;
  amountCents: number;
  source: string;
  links: Array<{ url: string; kind: string }>;
}
interface CreatedBody {
  event: EventBody;
  nextStep: { id: string; title: string; ownerPersonId: string; dueOn: string | null; isDeadline: boolean; chainId: string | null; position: number | null; status: string } | null;
  completedStep: { id: string; status: string; doneBy: string | null } | null;
}

describe("AC-TL-1: logging an entry", () => {
  it("AC-TL-1: a phone call of 10:15 to 10:30 is stored as 15 minutes by the caller at her rate and is the first entry of the timeline", async () => {
    const world = await seededWorld();
    app = world.app;
    const matter = await matterByCode("Φ-2026/041");

    const res = await call(app, "mt", "POST", `/matters/${matter.id}/events`, {
      occurredOn: TODAY, startTime: "10:15", endTime: "10:30", kind: "call", note: "Τηλεφωνική επικοινωνία με τον πελάτη (δοκιμή)", billable: true,
    });
    expect(res.statusCode).toBe(201);
    const created = body<CreatedBody>(res);
    expect(created.event).toMatchObject({
      occurredOn: TODAY, startTime: "10:15", endTime: "10:30", minutes: 15, kind: "call", billable: true,
      authorPersonId: world.mt.id, authorName: SEEDED_NAMES.mt, rateCents: 15000, amountCents: 3750, source: "composer",
    });
    expect(created.nextStep).toBeNull();
    expect(created.completedStep).toBeNull();

    const timeline = body<{ events: Array<{ id: string }> }>(await call(app, "mt", "GET", `/matters/${matter.id}/events`));
    expect(timeline.events).toHaveLength(7);
    expect(timeline.events[0]?.id).toBe(created.event.id);
  });
});

describe("AC-TL-2: an invalid entry is refused", () => {
  it("AC-TL-2: an empty note, equal times, a start without an end and the date 31/02/2026 each answer 400 naming the field and store nothing", async () => {
    const world = await officeWorld();
    app = world.app;
    const { matterId } = await createMatterWorld(world.office);
    const cases: Array<{ name: string; payload: Record<string, unknown>; fields: string[] }> = [
      { name: "empty note", payload: entry({ note: "" }), fields: ["note"] },
      { name: "end equal to start", payload: entry({ startTime: "10:00", endTime: "10:00" }), fields: ["endTime", "startTime"] },
      { name: "start without end", payload: entry({ startTime: "10:00" }), fields: ["endTime", "startTime"] },
      { name: "31/02/2026", payload: entry({ occurredOn: "2026-02-31" }), fields: ["occurredOn"] },
    ];
    for (const c of cases) {
      const res = await call(app, "mt", "POST", `/matters/${matterId}/events`, c.payload);
      expect(res.statusCode, c.name).toBe(400);
      expect(errorPaths(res).some((p) => c.fields.includes(p)), `${c.name}: the error names ${c.fields.join(" or ")}`).toBe(true);
      expect(await count("events"), `${c.name}: nothing stored`).toBe(0);
    }
  });

  it("AC-TL-2: a rate, an unknown field or a missing note is refused too, because the rate is always the server's snapshot", async () => {
    const world = await officeWorld();
    app = world.app;
    const { matterId } = await createMatterWorld(world.office);
    for (const payload of [entry({ rateCents: 100 }), entry({ colour: "red" }), { occurredOn: TODAY, kind: "note" }]) {
      const res = await call(app, "mt", "POST", `/matters/${matterId}/events`, payload);
      expect(res.statusCode, JSON.stringify(Object.keys(payload))).toBe(400);
    }
    expect(await count("events")).toBe(0);
  });
});

describe("AC-TL-4: an entry with a next step", () => {
  it("AC-TL-4: the entry and one standalone open step with the given owner, date and deadline mark exist; an unknown owner refuses the whole request", async () => {
    const world = await officeWorld();
    app = world.app;
    const { matterId } = await createMatterWorld(world.office);
    const nextStep = (ownerPersonId: string) => ({ title: "Αποστολή υπομνήματος στον πελάτη", ownerPersonId, dueOn: "2026-12-18", isDeadline: true });

    const res = await call(app, "mt", "POST", `/matters/${matterId}/events`, entry({ nextStep: nextStep(world.np.id) }));
    expect(res.statusCode).toBe(201);
    const created = body<CreatedBody>(res);
    expect(created.nextStep).toMatchObject({
      title: "Αποστολή υπομνήματος στον πελάτη", ownerPersonId: world.np.id, dueOn: "2026-12-18", isDeadline: true, chainId: null, position: null, status: "open",
    });
    expect(await count("events", "matter_id = $1", [matterId])).toBe(1);
    expect(await count("actions", "matter_id = $1 and chain_id is null and status = 'open' and owner_person_id = $2 and due_on = '2026-12-18' and is_deadline", [matterId, world.np.id])).toBe(1);

    const refused = await call(app, "mt", "POST", `/matters/${matterId}/events`, entry({ nextStep: nextStep(randomUUID()) }));
    expect(refused.statusCode).toBe(400);
    expect(errorPaths(refused).some((p) => p.startsWith("nextStep"))).toBe(true);
    expect(await count("events", "matter_id = $1", [matterId]), "no second event").toBe(1);
    expect(await count("actions", "matter_id = $1", [matterId]), "no second step").toBe(1);
  });
});

describe("AC-TL-6: an entry that completes a step", () => {
  it("AC-TL-6: the named open step of the same matter is done by the caller in the same request; a step of another matter or one already done refuses everything", async () => {
    const world = await seededWorld();
    app = world.app;
    const m051 = await matterByCode("Φ-2026/051");
    const m033 = await matterByCode("Φ-2026/033");
    const stepId = await stepIdByTitle("Τελικό σχέδιο σύμβασης εκτελούντος — εργαστήριο αναλύσεων");

    const res = await call(app, "mt", "POST", `/matters/${m051.id}/events`, entry({ note: "Στάλθηκε το τελικό σχέδιο", completeActionId: stepId }));
    expect(res.statusCode).toBe(201);
    const created = body<CreatedBody>(res);
    expect(created.completedStep).toMatchObject({ id: stepId, status: "done", doneBy: world.mt.id });
    expect(await count("actions", "id = $1 and status = 'done' and done_by = $2 and done_at is not null", [stepId, world.mt.id])).toBe(1);
    expect(await count("events", "id = $1", [created.event.id])).toBe(1);

    const events = await count("events");
    const otherMatterStep = await sql<{ id: string }>(
      `select id from actions where matter_id = $1 and status = 'open' order by position limit 1`, [m033.id],
    );
    const foreignStep = (otherMatterStep[0] as { id: string }).id;
    const onAnotherMatter = await call(app, "mt", "POST", `/matters/${m051.id}/events`, entry({ completeActionId: foreignStep }));
    expect(onAnotherMatter.statusCode).toBe(409);
    expect(await count("actions", "id = $1 and status = 'open'", [foreignStep]), "that step stays open").toBe(1);

    const doneStep = await sql<{ id: string }>(`select id from actions where matter_id = $1 and status = 'done' order by position limit 1`, [m033.id]);
    const alreadyDone = await call(app, "mt", "POST", `/matters/${m033.id}/events`, entry({ completeActionId: (doneStep[0] as { id: string }).id }));
    expect(alreadyDone.statusCode).toBe(409);
    expect(await count("events"), "neither refusal wrote an event").toBe(events);
  });
});

describe("AC-TL-8: an external associate as author", () => {
  it("AC-TL-8: an associate of the matter is stored as a non-billable author at rate 0 created by the caller; one who is not on the matter is refused", async () => {
    const world = await seededWorld();
    app = world.app;
    const matter = await matterByCode("Φ-2026/041");
    const person = async (name: string) => (await sql<{ id: string }>(`select id from people where full_name = $1`, [name]))[0]!.id;
    const sofia = await person("Σοφία Καραγιάννη");
    const dimitris = await person("Δημήτρης Αλεξίου");

    const res = await call(app, "mt", "POST", `/matters/${matter.id}/events`, entry({ authorPersonId: sofia, billable: true, note: "Επίδοση από τη δικαστική επιμελήτρια" }));
    expect(res.statusCode).toBe(201);
    const created = body<CreatedBody>(res);
    expect(created.event).toMatchObject({ authorPersonId: sofia, billable: false, rateCents: 0 });
    const row = await sql<{ author_person_id: string; billable: boolean; rate_cents: number; created_by: string }>(
      `select author_person_id, billable, rate_cents, created_by from events where id = $1`, [created.event.id],
    );
    expect(row[0]).toEqual({ author_person_id: sofia, billable: false, rate_cents: 0, created_by: world.mt.id });

    const before = await count("events");
    const refused = await call(app, "mt", "POST", `/matters/${matter.id}/events`, entry({ authorPersonId: dimitris }));
    expect(refused.statusCode).toBe(400);
    expect(await count("events")).toBe(before);
  });
});

describe("AC-TL-9: who may edit or delete an entry", () => {
  it("AC-TL-9: another non-admin user gets 403 and changes nothing; the creator and the admin may edit, the admin may delete; another practice's entry answers 404", async () => {
    const world = await officeWorld();
    app = world.app;
    const { matterId } = await createMatterWorld(world.office);
    const eventId = await insertEventRow(world.office.practiceId, { matterId, authorId: world.np.id, note: "Αρχικό κείμενο" });
    const noteOf = async (id: string) => (await sql<{ note: string }>(`select note from events where id = $1`, [id]))[0]?.note;

    expect((await call(app, "tl", "PATCH", `/events/${eventId}`, { note: "Αλλαγή από τρίτον" })).statusCode).toBe(403);
    expect((await call(app, "tl", "DELETE", `/events/${eventId}`)).statusCode).toBe(403);
    expect(await noteOf(eventId), "TL changed nothing").toBe("Αρχικό κείμενο");

    expect((await call(app, "np", "PATCH", `/events/${eventId}`, { note: "Κείμενο του δημιουργού" })).statusCode).toBe(200);
    expect(await noteOf(eventId)).toBe("Κείμενο του δημιουργού");

    const edited = await call(app, "mt", "PATCH", `/events/${eventId}`, { note: "Κείμενο της εταίρου" });
    expect(edited.statusCode).toBe(200);
    expect(body<EventBody>(edited).note).toBe("Κείμενο της εταίρου");
    expect(await noteOf(eventId)).toBe("Κείμενο της εταίρου");

    const foreign = await createMatterWorld(world.other, "Φ-2026/001");
    const foreignEvent = await insertEventRow(world.other.practiceId, { matterId: foreign.matterId, authorId: world.other.mt.id, note: "Ξένη εγγραφή" });
    expect((await call(app, "mt", "PATCH", `/events/${foreignEvent}`, { note: "Δεν επιτρέπεται" })).statusCode).toBe(404);
    expect((await call(app, "mt", "DELETE", `/events/${foreignEvent}`)).statusCode).toBe(404);
    expect(await noteOf(foreignEvent)).toBe("Ξένη εγγραφή");

    const deleted = await call(app, "mt", "DELETE", `/events/${eventId}`);
    expect(deleted.statusCode).toBe(204);
    expect(await count("events", "id = $1", [eventId])).toBe(0);
  });
});

describe("AC-TL-10: an archived matter is read-only", () => {
  async function archivedWorld(store: MemoryStore) {
    const world = await officeWorld({ storage: store, config: { STORAGE_DRIVER: "fs" } });
    const { clientId, categoryId } = await createMatterWorld(world.office, "Φ-2026/001");
    const matterId = await insertMatter(world.office.practiceId, {
      clientId, categoryId, leadPersonId: world.mt.id, code: "Φ-2025/009", title: "Αρχειοθετημένος φάκελος δοκιμής",
      status: "archived", openedOn: "2025-03-01", closedOn: "2025-09-30",
    });
    const eventId = await insertEventRow(world.office.practiceId, { matterId, authorId: world.mt.id, note: "Παλιά εγγραφή" });
    return { world, clientId, matterId, eventId };
  }

  it("AC-TL-10: a new entry, a new step and an upload to an archived matter each answer 409 matter.archived and store nothing", async () => {
    const store = new MemoryStore();
    const { world, matterId, eventId } = await archivedWorld(store);
    app = world.app;

    const event = await call(app, "mt", "POST", `/matters/${matterId}/events`, entry());
    expect(event.statusCode).toBe(409);
    expect(problemOf(event).code).toBe("matter.archived");
    const step = await call(app, "mt", "POST", `/matters/${matterId}/actions`, { title: "Νέο βήμα", ownerPersonId: world.mt.id, dueOn: "2026-12-20" });
    expect(step.statusCode).toBe(409);
    expect(problemOf(step).code).toBe("matter.archived");
    const upload = await postMultipart(app, "mt", `/events/${eventId}/attachments`, multipartUpload({ name: "έγγραφο.pdf", bytes: pdfBytes(2048), type: "application/pdf" }));
    expect(upload.statusCode).toBe(409);
    expect(problemOf(upload).code).toBe("matter.archived");

    expect(await count("events", "matter_id = $1", [matterId])).toBe(1);
    expect(await count("actions", "matter_id = $1", [matterId])).toBe(0);
    expect(await count("attachments")).toBe(0);
    expect(store.objects.size).toBe(0);
  });

  it("AC-TL-10: editing or deleting an entry, a step or an attachment, editing the matter, setting its named dates and replacing its chain steps are refused on an archived matter", async () => {
    const store = new MemoryStore();
    const { world, clientId, matterId, eventId } = await archivedWorld(store);
    app = world.app;
    const practiceId = world.office.practiceId;
    const standalone = await insertStep(practiceId, { matterId, ownerPersonId: world.mt.id, title: "Μεμονωμένο βήμα", dueOn: "2026-12-20" });
    const chainId = await insertChain(practiceId, matterId, { version: 3 });
    await insertChainStep(practiceId, { matterId, chainId, position: 1, ownerPersonId: world.mt.id, title: "Βήμα αλυσίδας", dueOn: "2026-12-21" });
    const file = await insertAttachmentRow({ practiceId, eventId, matterId, clientId, uploadedBy: world.mt.id, bytes: pdfBytes(2048), store });

    const attempts: Array<{ name: string; res: Promise<{ statusCode: number; body: string }> }> = [
      { name: "edit entry", res: call(app, "mt", "PATCH", `/events/${eventId}`, { note: "Αλλαγή" }) },
      { name: "delete entry", res: call(app, "mt", "DELETE", `/events/${eventId}`) },
      { name: "edit step", res: call(app, "mt", "PATCH", `/actions/${standalone}`, { title: "Άλλος τίτλος" }) },
      { name: "delete step", res: call(app, "mt", "DELETE", `/actions/${standalone}`) },
      { name: "delete attachment", res: call(app, "mt", "DELETE", `/attachments/${file.id}`) },
      { name: "edit matter", res: call(app, "mt", "PATCH", `/matters/${matterId}`, { title: "Νέος τίτλος" }) },
      { name: "named dates", res: call(app, "mt", "PUT", `/matters/${matterId}/anchor-dates`, { anchorDates: { "Ημερομηνία δοκιμής": "2026-07-14" } }) },
      { name: "replace chain steps", res: call(app, "mt", "PUT", `/matters/${matterId}/chains/${chainId}/steps`, { version: 3, steps: [] }) },
    ];
    for (const attempt of attempts) {
      const res = await attempt.res;
      expect(res.statusCode, attempt.name).toBe(409);
      expect(problemOf(res).code, attempt.name).toBe("matter.archived");
    }
    expect(await count("events", "id = $1 and note = 'Παλιά εγγραφή'", [eventId])).toBe(1);
    expect(await count("actions", "matter_id = $1", [matterId])).toBe(2);
    expect(await count("attachments", "id = $1", [file.id])).toBe(1);
    expect(store.objects.has(file.key)).toBe(true);
    expect(await count("matters", "id = $1 and title = 'Αρχειοθετημένος φάκελος δοκιμής'", [matterId])).toBe(1);
  });
});

describe("AC-TIME-4: the rate is a snapshot", () => {
  it("AC-TIME-4: the matter's override and the author's default are copied into each entry and a later change of the default alters none of them", async () => {
    const world = await seededWorld();
    app = world.app;
    const m045 = await matterByCode("Φ-2026/045");
    const m041 = await matterByCode("Φ-2026/041");
    const hour = (matterId: string, from: string, to: string) =>
      call(app!, "mt", "POST", `/matters/${matterId}/events`, entry({ startTime: from, endTime: to }));

    const first = await hour(m045.id, "09:00", "10:00");
    const second = await hour(m041.id, "09:00", "10:00");
    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(201);
    const a = body<CreatedBody>(first).event;
    const b = body<CreatedBody>(second).event;
    expect([a.rateCents, b.rateCents]).toEqual([18000, 15000]);
    expect([a.amountCents, b.amountCents]).toEqual([18000, 15000]);

    await sql(`update people set default_rate_cents = 20000 where id = $1`, [world.mt.id]);
    const stored = await sql<{ rate_cents: number }>(`select rate_cents from events where id in ($1, $2) order by rate_cents`, [a.id, b.id]);
    expect(stored.map((r) => r.rate_cents)).toEqual([15000, 18000]);

    const third = await hour(m041.id, "11:00", "12:00");
    expect(third.statusCode).toBe(201);
    expect(body<CreatedBody>(third).event.rateCents).toBe(20000);
  });
});

describe("AC-TIME-5: minutes from the times", () => {
  it("AC-TIME-5: 10:15 to 10:30 is 15 minutes, no times is 0 and 23:00 to 23:59 is 59", async () => {
    const world = await officeWorld();
    app = world.app;
    const { matterId } = await createMatterWorld(world.office);
    const cases: Array<{ payload: Record<string, unknown>; minutes: number }> = [
      { payload: entry({ startTime: "10:15", endTime: "10:30" }), minutes: 15 },
      { payload: entry(), minutes: 0 },
      { payload: entry({ startTime: "23:00", endTime: "23:59" }), minutes: 59 },
    ];
    for (const c of cases) {
      const res = await call(app, "mt", "POST", `/matters/${matterId}/events`, c.payload);
      expect(res.statusCode, JSON.stringify(c.payload)).toBe(201);
      const created = body<CreatedBody>(res).event;
      expect(created.minutes).toBe(c.minutes);
      expect((await sql<{ minutes: number }>(`select minutes from events where id = $1`, [created.id]))[0]?.minutes).toBe(c.minutes);
    }
  });
});

describe("AC-LINK-1: a pasted link is stored with its kind", () => {
  it("AC-LINK-1: a Dropbox URL is stored as kind dropbox and a Mail message URL as kind email", async () => {
    const world = await seededWorld();
    app = world.app;
    const matter = await matterByCode("Φ-2026/041");

    const res = await call(app, "mt", "POST", `/matters/${matter.id}/events`, entry({
      links: [{ url: "https://www.dropbox.com/s/abc/ektesi.pdf" }, { url: "message://%3Cabc@mail%3E", label: "Μήνυμα πελάτη" }],
    }));
    expect(res.statusCode).toBe(201);
    const created = body<CreatedBody>(res).event;
    expect(created.links.map((l) => [l.url, l.kind])).toEqual([
      ["https://www.dropbox.com/s/abc/ektesi.pdf", "dropbox"],
      ["message://%3Cabc@mail%3E", "email"],
    ]);
    const stored = await sql<{ kind: string }>(`select kind from event_links where event_id = $1 order by kind`, [created.id]);
    expect(stored.map((r) => r.kind)).toEqual(["dropbox", "email"]);
  });
});

describe("AC-LINK-2: link limits", () => {
  it("AC-LINK-2: eleven links and a javascript: link are refused with nothing stored; ten links are accepted", async () => {
    const world = await officeWorld();
    app = world.app;
    const { matterId } = await createMatterWorld(world.office);
    const links = (n: number) => Array.from({ length: n }, (_, i) => ({ url: `https://example.test/ekthesi-${i + 1}` }));

    const tooMany = await call(app, "mt", "POST", `/matters/${matterId}/events`, entry({ links: links(11) }));
    expect(tooMany.statusCode).toBe(400);
    const script = await call(app, "mt", "POST", `/matters/${matterId}/events`, entry({ links: [{ url: "javascript:alert(1)" }] }));
    expect(script.statusCode).toBe(400);
    expect(await count("events")).toBe(0);
    expect(await count("event_links")).toBe(0);

    const ten = await call(app, "mt", "POST", `/matters/${matterId}/events`, entry({ links: links(10) }));
    expect(ten.statusCode).toBe(201);
    expect(await count("event_links")).toBe(10);
  });
});

describe("AC-PERM-5: rates are the admin's to change", () => {
  it("AC-PERM-5: a non-admin gets 403 when setting a matter's or an entry's rate, the admin gets 200, and no request can set a rate when creating an entry", async () => {
    const world = await officeWorld();
    app = world.app;
    const { matterId } = await createMatterWorld(world.office);
    const eventId = await insertEventRow(world.office.practiceId, { matterId, authorId: world.np.id, minutes: 60, rateCents: 11000 });
    const matterRate = async () => (await sql<{ rate_cents: number | null }>(`select rate_cents from matters where id = $1`, [matterId]))[0]?.rate_cents ?? null;
    const eventRate = async () => (await sql<{ rate_cents: number }>(`select rate_cents from events where id = $1`, [eventId]))[0]?.rate_cents;

    expect((await call(app, "np", "PATCH", `/matters/${matterId}`, { rateCents: 20000 })).statusCode).toBe(403);
    expect((await call(app, "np", "PATCH", `/events/${eventId}`, { rateCents: 9000 })).statusCode).toBe(403);
    expect(await matterRate()).toBeNull();
    expect(await eventRate()).toBe(11000);

    const matterRes = await call(app, "mt", "PATCH", `/matters/${matterId}`, { rateCents: 20000 });
    expect(matterRes.statusCode).toBe(200);
    expect(body<{ matter: { rateCents: number | null } }>(matterRes).matter.rateCents).toBe(20000);
    const eventRes = await call(app, "mt", "PATCH", `/events/${eventId}`, { rateCents: 9000 });
    expect(eventRes.statusCode).toBe(200);
    expect(body<EventBody>(eventRes).rateCents).toBe(9000);
    expect(await matterRate()).toBe(20000);
    expect(await eventRate()).toBe(9000);

    const events = await count("events");
    expect((await call(app, "mt", "POST", `/matters/${matterId}/events`, entry({ rateCents: 5000 }))).statusCode).toBe(400);
    expect(await count("events")).toBe(events);
  });
});
