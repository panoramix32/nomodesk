// Wave 2 acceptance test of the audit trail of writes (SPEC §7): NP performs the nine kinds of write of wave 2 and each
// adds exactly one row with the entity, client and matter ids and field names only; a recorder that fails fails the write
// and leaves nothing behind. The recorder is the in-memory RecordingAudit of the test app.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Chain, Client, EventCreatedResponse, MatterOpenedResponse } from "@nomodesk/shared";
import type { AuditEntry } from "../../src/lib/audit.js";
import type { TestApp } from "../helpers/index.js";
import { count, matterByCode, sql } from "../helpers/ac/office.js";
import { multipartUpload, pdfBytes } from "../helpers/ac/files.js";
import { MemoryStore } from "../helpers/ac/store.js";
import { body, call, categoryIdByName, clientIdByShortName, insertEventRow, postMultipart, seededWorld, type SeededWorld } from "../helpers/ac/wave2.js";

let app: TestApp | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

async function world(): Promise<SeededWorld & { store: MemoryStore }> {
  const store = new MemoryStore();
  const w = await seededWorld({ storage: store, config: { STORAGE_DRIVER: "fs", STORAGE_FS_DIR: mkdtempSync(join(tmpdir(), "nomodesk-w2-")) } as never });
  app = w.app;
  return { ...w, store };
}

const CLIENT_NAME = "Εταιρεία Ελέγχου Καταγραφής Ε.Π.Ε.";
const PHONE = "2310555019";
const NOTE = "Εμπιστευτική σημείωση καταγραφής";
const FILE_NAME = "Εμπιστευτικό αρχείο καταγραφής.pdf";
const MATTER_TITLE = "Εμπιστευτικός τίτλος φακέλου καταγραφής";
const SECRET_TEXTS = [CLIENT_NAME, PHONE, NOTE, FILE_NAME, MATTER_TITLE, "Εμπιστευτικ", "Εταιρεία Ελέγχου"];

const META_KEY = /^(fields|count|length|[a-z]+Count|[a-z]+Length)$/;

function expectNames(entry: AuditEntry | undefined, expected: string[] | null) {
  expect(entry).toBeDefined();
  const meta = entry?.meta ?? {};
  for (const key of Object.keys(meta)) expect(key, `meta key ${key}`).toMatch(META_KEY);
  if (expected) expect(meta.fields).toEqual(expected);
  const text = JSON.stringify(entry);
  for (const secret of SECRET_TEXTS) expect(text, `row must not hold "${secret}"`).not.toContain(secret);
}

describe("AC-AUDIT-10: every write is audited once, in the same transaction", () => {
  it("AC-AUDIT-10: NP's nine writes each add exactly one audit row with the matching action and ids, and field names only", async () => {
    const w = await world();
    const audit = w.app.recordedAudit!;
    const step = async <T>(name: string, run: () => Promise<T>): Promise<{ result: T; rows: AuditEntry[] }> => {
      audit.clear();
      const result = await run();
      const rows = [...audit.entries];
      expect(rows, `${name}: exactly one audit row`).toHaveLength(1);
      expect(rows[0]).toMatchObject({ practiceId: w.practiceId, actorPersonId: w.np.id });
      return { result, rows };
    };

    // 1 create a client
    const created = await step("create client", () => call(w.app, "np", "POST", "/clients", { name: CLIENT_NAME, type: "legal", phone: PHONE }));
    expect(created.result.statusCode).toBe(201);
    const client = body<Client>(created.result);
    expect(created.rows[0]).toMatchObject({ action: "create", entityType: "client", entityId: client.id, clientId: client.id });
    expectNames(created.rows[0], null);

    // 2 edit it
    const edited = await step("edit client", () => call(w.app, "np", "PATCH", `/clients/${client.id}`, { phone: "2310555020" }));
    expect(edited.result.statusCode).toBe(200);
    expect(edited.rows[0]).toMatchObject({ action: "update", entityType: "client", entityId: client.id, clientId: client.id });
    expectNames(edited.rows[0], ["phone"]);

    // 3 open a matter
    const opened = await step("open matter", async () =>
      call(w.app, "np", "POST", "/matters", {
        clientId: client.id, categoryId: await categoryIdByName("Ενοχικό"), title: MATTER_TITLE, leadPersonId: w.np.id,
      }),
    );
    expect(opened.result.statusCode).toBe(201);
    const matter = body<MatterOpenedResponse>(opened.result).matter;
    expect(opened.rows[0]).toMatchObject({ action: "create", entityType: "matter", entityId: matter.id, clientId: client.id, matterId: matter.id });
    expectNames(opened.rows[0], null);

    // 4 post an event
    const posted = await step("post event", () =>
      call(w.app, "np", "POST", `/matters/${matter.id}/events`, { occurredOn: "2026-12-14", kind: "note", note: NOTE, billable: true }),
    );
    expect(posted.result.statusCode).toBe(201);
    const event = body<EventCreatedResponse>(posted.result).event;
    expect(posted.rows[0]).toMatchObject({ action: "create", entityType: "event", entityId: event.id, clientId: client.id, matterId: matter.id });
    expectNames(posted.rows[0], null);

    // 5 edit the event
    const eventEdited = await step("edit event", () => call(w.app, "np", "PATCH", `/events/${event.id}`, { note: `${NOTE} (διορθωμένη)` }));
    expect(eventEdited.result.statusCode).toBe(200);
    expect(eventEdited.rows[0]).toMatchObject({ action: "update", entityType: "event", entityId: event.id, clientId: client.id, matterId: matter.id });
    expectNames(eventEdited.rows[0], ["note"]);

    // 6 upload a file
    const uploaded = await step("upload", () =>
      postMultipart(w.app, "np", `/events/${event.id}/attachments`, multipartUpload({ name: FILE_NAME, bytes: pdfBytes(4096, "audit"), type: "application/pdf" })),
    );
    expect(uploaded.result.statusCode).toBe(201);
    const attachmentId = body<{ id: string }>(uploaded.result).id;
    expect(uploaded.rows[0]).toMatchObject({ action: "upload", entityType: "attachment", entityId: attachmentId, clientId: client.id, matterId: matter.id });
    expectNames(uploaded.rows[0], null);

    // 7 delete the file
    const fileDeleted = await step("delete file", () => call(w.app, "np", "DELETE", `/attachments/${attachmentId}`));
    expect(fileDeleted.result.statusCode).toBe(204);
    expect(fileDeleted.rows[0]).toMatchObject({ action: "delete", entityType: "attachment", entityId: attachmentId, clientId: client.id, matterId: matter.id });
    expectNames(fileDeleted.rows[0], null);

    // 8 delete the event
    const eventDeleted = await step("delete event", () => call(w.app, "np", "DELETE", `/events/${event.id}`));
    expect(eventDeleted.result.statusCode).toBe(204);
    expect(eventDeleted.rows[0]).toMatchObject({ action: "delete", entityType: "event", entityId: event.id, clientId: client.id, matterId: matter.id });
    expectNames(eventDeleted.rows[0], null);

    // 9 replace a chain's steps
    const seededMatter = await matterByCode("Φ-2026/057");
    const chain = (await sql<{ id: string; version: number }>(`select id, version from chains where matter_id = $1`, [seededMatter.id]))[0]!;
    const open = await sql<{ id: string; title: string; owner_person_id: string; due_on: string }>(
      `select id, title, owner_person_id, due_on::text as due_on from actions where chain_id = $1 order by position`, [chain.id],
    );
    const replaced = await step("replace chain steps", () =>
      call(w.app, "np", "PUT", `/matters/${seededMatter.id}/chains/${chain.id}/steps`, {
        version: chain.version,
        steps: open.map((s) => ({ id: s.id, title: s.title, ownerPersonId: s.owner_person_id, dueOn: s.due_on, isDeadline: false })),
      }),
    );
    expect(replaced.result.statusCode).toBe(200);
    expect(body<Chain>(replaced.result).version).toBe(chain.version + 1);
    expect(replaced.rows[0]).toMatchObject({
      action: "replace_steps", entityType: "chain", entityId: chain.id, clientId: seededMatter.clientId, matterId: seededMatter.id,
    });
    expectNames(replaced.rows[0], null);
  });

  it("AC-AUDIT-10: when the audit insert fails each write answers 500 and leaves no client, edit, entry, matter, counter, step, file or chain version behind", async () => {
    const w = await world();
    const audit = w.app.recordedAudit!;
    const matter = await matterByCode("Φ-2026/041");
    const chainMatter = await matterByCode("Φ-2026/057");
    const clientId = await clientIdByShortName("Ραφαηλίδης");
    const categoryId = await categoryIdByName("Ενοχικό");
    const eventId = await insertEventRow(w.practiceId, { matterId: matter.id, authorId: w.np.id, note: "Παλιά σημείωση του ΝΠ" });
    const chain = (await sql<{ id: string; version: number }>(`select id, version from chains where matter_id = $1`, [chainMatter.id]))[0]!;
    const phoneOf = async () => (await sql<{ phone: string | null }>(`select phone from clients where id = $1`, [clientId]))[0]?.phone;
    const phoneBefore = await phoneOf();
    const noteBefore = (await sql<{ note: string }>(`select note from events where id = $1`, [eventId]))[0]?.note;
    const counts = async () => ({
      clients: await count("clients"), events: await count("events"), matters: await count("matters"), actions: await count("actions"),
      attachments: await count("attachments"), objects: w.store.objects.size,
      lastSeq: (await sql<{ last_seq: number }>(`select last_seq from matter_counters where practice_id = $1 and year = 2026`, [w.practiceId]))[0]?.last_seq,
      chainVersion: (await sql<{ version: number }>(`select version from chains where id = $1`, [chain.id]))[0]?.version,
    });
    const before = await counts();

    audit.fail();
    const attempts = [
      call(w.app, "np", "POST", "/clients", { name: CLIENT_NAME, type: "legal" }),
      call(w.app, "np", "PATCH", `/clients/${clientId}`, { phone: "2310555021" }),
      call(w.app, "np", "POST", "/matters", { clientId, categoryId, title: MATTER_TITLE, leadPersonId: w.np.id }),
      call(w.app, "np", "POST", `/matters/${matter.id}/events`, {
        occurredOn: "2026-12-14", note: NOTE, nextStep: { title: "Βήμα που δεν θα μείνει", ownerPersonId: w.np.id, dueOn: "2026-12-20" },
      }),
      call(w.app, "np", "PATCH", `/events/${eventId}`, { note: "Αλλαγή που δεν θα μείνει" }),
      postMultipart(w.app, "np", `/events/${eventId}/attachments`, multipartUpload({ name: FILE_NAME, bytes: pdfBytes(4096, "audit-fail"), type: "application/pdf" })),
      call(w.app, "np", "PUT", `/matters/${chainMatter.id}/chains/${chain.id}/steps`, { version: chain.version, steps: [] }),
    ];
    const results = [];
    for (const attempt of attempts) results.push(await attempt);
    expect(results.map((r) => r.statusCode)).toEqual([500, 500, 500, 500, 500, 500, 500]);

    expect(await counts()).toEqual(before);
    expect(await phoneOf()).toBe(phoneBefore);
    expect((await sql<{ note: string }>(`select note from events where id = $1`, [eventId]))[0]?.note).toBe(noteBefore);

    audit.succeed();
    const control = await call(w.app, "np", "POST", "/clients", { name: CLIENT_NAME, type: "legal" });
    expect(control.statusCode).toBe(201);
  });
});
