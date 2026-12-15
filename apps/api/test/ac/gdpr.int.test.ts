// Wave 3 acceptance tests of the data-subject rights (SPEC §5.1, §7, §8, §11.2): the ZIP export of a client, the confirmed
// deletion of a client with its files, invoices and payments, the own-data export of a staff user and the removal of a
// staff user's credentials. Seeded data on the reference day with the ten seeded files in an in-memory store; callers are
// fake sessions chosen by header. Audit rows the export must find are written with SQL, the rows a request writes are read
// from the recorder of the test app.
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { MyDataExport } from "@nomodesk/shared";
import type { TestApp } from "../helpers/index.js";
import { count, sql } from "../helpers/ac/office.js";
import { body, call, clientIdByShortName, problemOf, SEEDED_NAMES } from "../helpers/ac/wave2.js";
import {
  businessRowCounts, clientIdByExactName, insertAuditRows, readZip, rowsOfClient, seededWorldWithFiles, type FilesWorld,
} from "../helpers/ac/wave3-data.js";

let app: TestApp | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

async function world(): Promise<FilesWorld> {
  const w = await seededWorldWithFiles();
  app = w.app;
  return w;
}

const IATRIKO = "Ιατρικό Κέντρο Καλαμαριάς Ι.Κ.Ε.";
const IATRIKO_SHORT = "Ιατρ. Κέντρο Καλαμαριάς";
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

/** The folder names a matter code may take inside the ZIP: the code as it is, or with its slash made safe. */
const folderCandidates = (code: string) => [code, code.replace(/\//g, "-"), code.replace(/\//g, "_")];

describe("AC-GDPR-1: the export of a client", () => {
  it("AC-GDPR-1: MT gets a ZIP with client.json (the client, its 4 matters, steps, events, links, invoices, payments), access-log.json and every attachment byte-identical under files/<matter code>/, and nothing of another client", async () => {
    const w = await world();
    const clientId = await clientIdByShortName("ΒΟΡΤΥΠ");
    const mine = await rowsOfClient(clientId);
    expect(mine.matterIds, "the seed gives ΒΟΡΤΥΠ 4 matters").toHaveLength(4);
    expect(mine.attachmentIds.length, "the seed gives ΒΟΡΤΥΠ files").toBeGreaterThan(0);
    expect(mine.invoiceIds.length, "the seed gives ΒΟΡΤΥΠ invoices").toBeGreaterThan(0);

    const otherClients = (await sql<{ id: string }>(`select id from clients where id <> $1`, [clientId])).map((r) => r.id);
    const others = await Promise.all(otherClients.map((id) => rowsOfClient(id)));
    const myAudit = await insertAuditRows(w.practiceId, { actorPersonId: w.mt.id, clientId, count: 2 });
    const otherAudit = await insertAuditRows(w.practiceId, { actorPersonId: w.mt.id, clientId: otherClients[0] as string, count: 2 });

    const res = await call(w.app, "mt", "GET", `/clients/${clientId}/export`);
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("application/zip");
    const files = readZip(res.rawPayload);
    const names = [...files.keys()];
    expect(names).toContain("client.json");
    expect(names).toContain("access-log.json");

    const clientJson = JSON.parse((files.get("client.json") ?? Buffer.from("{}")).toString("utf8")) as { client?: { id?: string }; matters?: unknown[] };
    expect(clientJson.client?.id, "client.json holds the client").toBe(clientId);
    expect(clientJson.matters, "client.json holds the 4 matters").toHaveLength(4);
    const clientText = (files.get("client.json") ?? Buffer.alloc(0)).toString("utf8");
    for (const [what, ids] of [
      ["matters", mine.matterIds], ["steps", mine.stepIds], ["events", mine.eventIds], ["links", mine.linkIds],
      ["invoices", mine.invoiceIds], ["payments", mine.paymentIds],
    ] as const) {
      expect(ids.length, `the seed gives ΒΟΡΤΥΠ ${what}`).toBeGreaterThan(0);
      for (const id of ids) expect(clientText, `client.json holds the ${what} row ${id}`).toContain(id);
    }

    const accessText = (files.get("access-log.json") ?? Buffer.alloc(0)).toString("utf8");
    for (const id of myAudit) expect(accessText, "access-log.json holds the audit rows of the client").toContain(id);
    for (const id of otherAudit) expect(accessText, "access-log.json holds no audit row of another client").not.toContain(id);

    // One file per attachment under files/<matter code>/, byte-identical to the stored object.
    const attachments = await sql<{ id: string; storage_key: string; code: string }>(
      `select a.id, a.storage_key, m.code from attachments a join matters m on m.id = a.matter_id where a.client_id = $1`,
      [clientId],
    );
    const fileNames = names.filter((name) => name.startsWith("files/"));
    expect(fileNames, "one file per attachment").toHaveLength(attachments.length);
    for (const code of new Set(attachments.map((a) => a.code))) {
      const expected = attachments
        .filter((a) => a.code === code)
        .map((a) => sha256((w.store.objects.get(a.storage_key) as { body: Buffer }).body))
        .sort();
      const inZip = fileNames
        .filter((name) => folderCandidates(code).some((folder) => name.startsWith(`files/${folder}/`)))
        .map((name) => sha256(files.get(name) as Buffer))
        .sort();
      expect(inZip, `the files of ${code}, byte for byte`).toEqual(expected);
    }

    // Nothing of any other client: no id of their rows anywhere in the archive.
    const everything = [clientText, accessText, ...names].join("\n");
    for (const other of others) {
      const foreign = [
        ...other.matterIds, ...other.stepIds, ...other.eventIds, ...other.linkIds, ...other.attachmentIds, ...other.invoiceIds,
        ...other.paymentIds, other.clientId, ...other.matterCodes.map((code) => `files/${code}`),
      ];
      for (const id of foreign) expect(everything, `the archive holds nothing of the client ${other.clientId}`).not.toContain(id);
    }
  });
});

describe("AC-GDPR-2: only an admin exports or deletes a client", () => {
  it("AC-GDPR-2: NP gets 403 for a client export and for a client deletion, and nothing is exported or deleted", async () => {
    const w = await world();
    const clientId = await clientIdByExactName(IATRIKO);
    const before = await businessRowCounts();
    const keysBefore = w.store.keys();
    const requests = [
      { name: "export", method: "GET" as const, url: `/clients/${clientId}/export`, payload: undefined },
      { name: "deletion", method: "DELETE" as const, url: `/clients/${clientId}`, payload: { confirmName: IATRIKO } },
    ];
    for (const request of requests) {
      const res = await call(w.app, "np", request.method, request.url, request.payload);
      expect(res.statusCode, `${request.name} by NP`).toBe(403);
      expect(res.headers["content-type"] ?? "", `${request.name}: no archive`).not.toContain("application/zip");
    }
    expect(await businessRowCounts(), "no row deleted").toEqual(before);
    expect(w.store.keys(), "no object deleted").toEqual(keysBefore);
  });
});

describe("AC-GDPR-3: the deletion of a client", () => {
  it("AC-GDPR-3: MT deletes the Ιατρικό Κέντρο with its exact name and the client, its 2 matters, steps, events, links, attachments, objects, invoice Α-0389 and payment are gone while one new audit row holds the id and counts but not the name", async () => {
    const w = await world();
    const clientId = await clientIdByExactName(IATRIKO);
    const mine = await rowsOfClient(clientId);
    expect(mine.matterIds).toHaveLength(2);
    expect(mine.stepIds.length).toBeGreaterThan(0);
    expect(mine.eventIds.length).toBeGreaterThan(0);
    expect(mine.attachmentIds.length, "the seed gives the client a file").toBeGreaterThan(0);
    expect(mine.invoiceNumbers).toContain("Α-0389");
    expect(mine.paymentIds.length).toBeGreaterThan(0);
    for (const key of mine.storageKeys) expect(w.store.objects.has(key), "the object is stored").toBe(true);

    const before = await businessRowCounts();
    const objectsBefore = w.store.keys().length;
    const earlierAudit = await insertAuditRows(w.practiceId, { actorPersonId: w.mt.id, clientId, count: 3 });
    w.app.recordedAudit!.clear();

    const res = await call(w.app, "mt", "DELETE", `/clients/${clientId}`, { confirmName: IATRIKO });
    expect(res.statusCode).toBe(204);

    expect(await count("clients", "id = $1", [clientId])).toBe(0);
    expect(await count("matters", "client_id = $1", [clientId])).toBe(0);
    expect(await count("actions", "matter_id = any($1::uuid[])", [mine.matterIds])).toBe(0);
    expect(await count("events", "matter_id = any($1::uuid[])", [mine.matterIds])).toBe(0);
    expect(await count("event_links", "id = any($1::uuid[])", [mine.linkIds])).toBe(0);
    expect(await count("attachments", "client_id = $1", [clientId])).toBe(0);
    expect(await count("invoices", "client_id = $1", [clientId])).toBe(0);
    expect(await count("payments", "id = any($1::uuid[])", [mine.paymentIds])).toBe(0);
    for (const key of mine.storageKeys) expect(w.store.objects.has(key), "the object is removed").toBe(false);
    expect(w.store.keys().length, "no other object is removed").toBe(objectsBefore - mine.storageKeys.length);

    const after = await businessRowCounts();
    expect(after.clients, "no other client is deleted").toBe((before.clients ?? 0) - 1);
    expect(after.invoices, "no other invoice is deleted").toBe((before.invoices ?? 0) - mine.invoiceIds.length);

    expect(await count("audit_log", "id = any($1::uuid[])", [earlierAudit]), "earlier audit rows remain").toBe(earlierAudit.length);
    const written = w.app.recordedAudit!.entries;
    expect(written, "one new audit row").toHaveLength(1);
    const row = written[0] as NonNullable<(typeof written)[number]>;
    expect(row.clientId).toBe(clientId);
    expect(Object.values(row.meta ?? {}).some((value) => typeof value === "number"), "the row holds row counts").toBe(true);
    const text = JSON.stringify(row);
    for (const secret of [IATRIKO, IATRIKO_SHORT, "Καλαμαριάς", "Α-0389"]) {
      expect(text, `the row must not hold "${secret}"`).not.toContain(secret);
    }
  });
});

describe("AC-GDPR-4: a deleted client is gone from every read", () => {
  it("AC-GDPR-4: after the deletion the client card answers 404 and the lookup, Φάκελοι and the finance statement hold no trace of the client, its matters or its invoice", async () => {
    const w = await world();
    const clientId = await clientIdByExactName(IATRIKO);
    const mine = await rowsOfClient(clientId);
    const preLookup = body<{ clients: Array<{ id: string }> }>(await call(w.app, "mt", "GET", `/lookup?q=${encodeURIComponent("ιατρικο")}`));
    expect(preLookup.clients.map((c) => c.id), "before the deletion the lookup finds the client").toContain(clientId);

    const deleted = await call(w.app, "mt", "DELETE", `/clients/${clientId}`, { confirmName: IATRIKO });
    expect(deleted.statusCode).toBe(204);

    const traces = [clientId, ...mine.matterIds, ...mine.matterCodes, ...mine.invoiceIds, "Α-0389", "Ιατρικό Κέντρο", IATRIKO_SHORT];
    const reads = [
      { name: "client card", url: `/clients/${clientId}`, status: 404 },
      { name: "lookup", url: `/lookup?q=${encodeURIComponent("ιατρικο")}`, status: 200 },
      { name: "register", url: "/register", status: 200 },
      { name: "finance statement", url: "/finance/statement", status: 200 },
    ];
    for (const read of reads) {
      const res = await call(w.app, "mt", "GET", read.url);
      expect(res.statusCode, read.name).toBe(read.status);
      if (read.status === 200) {
        for (const trace of traces) expect(res.body, `${read.name} holds no ${trace}`).not.toContain(trace);
      }
    }
  });
});

describe("AC-GDPR-5: the deletion needs the exact name", () => {
  it("AC-GDPR-5: deleting with the short name as confirmName answers 400 and every row and object of the client still exists", async () => {
    const w = await world();
    const clientId = await clientIdByExactName(IATRIKO);
    const before = await businessRowCounts();
    const keysBefore = w.store.keys();

    const res = await call(w.app, "mt", "DELETE", `/clients/${clientId}`, { confirmName: IATRIKO_SHORT });
    expect(res.statusCode).toBe(400);
    expect(typeof problemOf(res).code, "a problem answer").toBe("string");
    expect(await businessRowCounts(), "every row still exists").toEqual(before);
    expect(w.store.keys(), "every object still exists").toEqual(keysBefore);
  });
});

describe("AC-GDPR-6: the own-data export", () => {
  it("AC-GDPR-6: NP gets his profile and his own audit entries as JSON and no entry of another person", async () => {
    const w = await world();
    const clientId = await clientIdByShortName("ΒΟΡΤΥΠ");
    const mine = await insertAuditRows(w.practiceId, { actorPersonId: w.np.id, clientId, count: 3 });
    const theirs = await insertAuditRows(w.practiceId, { actorPersonId: w.mt.id, clientId, count: 2 });

    const res = await call(w.app, "np", "GET", "/me/export");
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("application/json");
    const parsed = MyDataExport.safeParse(JSON.parse(res.body));
    expect(parsed.success, "the answer is a MyDataExport").toBe(true);
    const data = parsed.data as NonNullable<typeof parsed.data>;
    expect(data.person).toMatchObject({ id: w.np.id, fullName: SEEDED_NAMES.np, email: w.np.email });
    const ids = data.auditEntries.map((entry) => entry.id);
    for (const id of mine) expect(ids, "his own entries").toContain(id);
    for (const id of theirs) expect(ids, "no entry of another person").not.toContain(id);
    for (const entry of data.auditEntries) expect(entry.actorPersonId, "every entry is his").toBe(w.np.id);
  });
});

describe("AC-GDPR-9: the export limit", () => {
  it("AC-GDPR-9: MT's sixth client export within an hour answers 429 after five that succeeded", async () => {
    const w = await world();
    const clientId = await clientIdByExactName(IATRIKO);
    for (let n = 1; n <= 5; n += 1) {
      const res = await call(w.app, "mt", "GET", `/clients/${clientId}/export`);
      expect(res.statusCode, `export ${n}`).toBe(200);
    }
    const sixth = await call(w.app, "mt", "GET", `/clients/${clientId}/export`);
    expect(sixth.statusCode).toBe(429);
  });
});

describe("AC-ADMIN-12: removing a staff user", () => {
  it("AC-ADMIN-12: MT removes TL and his login, credential, session and calendar feed are gone, his person is inactive with no email, his entries keep his name and one audit row records the removal", async () => {
    const w = await world();
    const authUserId = w.tl.authUserId as string;
    expect(authUserId, "the seed gives TL a login").toBeTruthy();
    await sql(
      `insert into auth_session (id, expires_at, token, user_id) values ('session-tl-test', now() + interval '1 day', 'token-tl-test-not-a-secret', $1)`,
      [authUserId],
    );
    await sql(`insert into calendar_feeds (practice_id, person_id, token_hash) values ($1, $2, $3)`, [
      w.practiceId, w.tl.id, createHash("sha256").update("fake-feed-token-test").digest("hex"),
    ]);
    const authored = await sql<{ matter_id: string }>(`select distinct matter_id from events where author_person_id = $1`, [w.tl.id]);
    expect(authored.length, "TL authored entries in the seed").toBeGreaterThan(0);
    const eventsBefore = await count("events", "author_person_id = $1", [w.tl.id]);
    expect(await count("auth_account", "user_id = $1", [authUserId]), "TL has a credential").toBeGreaterThan(0);
    w.app.recordedAudit!.clear();

    const res = await call(w.app, "mt", "DELETE", `/users/${w.tl.id}`);
    expect(res.statusCode).toBe(204);

    expect(await count("auth_user", "id = $1", [authUserId])).toBe(0);
    expect(await count("auth_account", "user_id = $1", [authUserId])).toBe(0);
    expect(await count("auth_session", "user_id = $1", [authUserId])).toBe(0);
    expect(await count("calendar_feeds", "person_id = $1", [w.tl.id])).toBe(0);
    const person = await sql<{ active: boolean; email: string | null; auth_user_id: string | null }>(
      `select active, email, auth_user_id from people where id = $1`,
      [w.tl.id],
    );
    expect(person).toEqual([{ active: false, email: null, auth_user_id: null }]);
    expect(await count("events", "author_person_id = $1", [w.tl.id]), "his entries stay").toBe(eventsBefore);
    const written = w.app.recordedAudit!.entries;
    expect(written, "one audit row").toHaveLength(1);
    expect(written[0]).toMatchObject({ action: "remove", entityId: w.tl.id });

    const timeline = await call(w.app, "mt", "GET", `/matters/${(authored[0] as { matter_id: string }).matter_id}/events`);
    const entries = body<{ events: Array<{ authorPersonId: string; authorName: string }> }>(timeline).events;
    expect(entries.filter((e) => e.authorPersonId === w.tl.id).map((e) => e.authorName), "his entries still carry his name").toContain(SEEDED_NAMES.tl);
  });
});
