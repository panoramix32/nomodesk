// Unit tests of the audit module's pure parts: the meta allow-list, the microsecond cursor, entry validation, the
// fail-closed recorder (with a fake database handle) and the retention bound. No database.
import { describe, expect, it } from "vitest";
import type { Db } from "../../db/client.js";
import type { AuditEntry } from "../../lib/audit.js";
import { AppError } from "../../lib/problem.js";
import { decodeAuditCursor, encodeAuditCursor } from "./cursor.js";
import { MAX_META_FIELDS, sanitizeAuditMeta } from "./meta.js";
import { AuditEntryError, PgAuditRecorder, toAuditRow } from "./recorder.js";
import { assertRetentionMonths, purgeAuditLog, toAuditListEntry } from "./service.js";

const PRACTICE = "0b5f8f6e-1c1e-4c4f-9f43-6d1d7d3c0a01";
const PERSON = "0b5f8f6e-1c1e-4c4f-9f43-6d1d7d3c0a02";
const CLIENT = "0b5f8f6e-1c1e-4c4f-9f43-6d1d7d3c0a03";

const entry = (over: Partial<AuditEntry> = {}): AuditEntry => ({
  practiceId: PRACTICE,
  actorPersonId: PERSON,
  action: "update",
  entityType: "client",
  entityId: CLIENT,
  clientId: CLIENT,
  ip: "198.51.100.7",
  requestId: "7f1d2c3b-0000-4000-8000-000000000001",
  ...over,
});

describe("audit meta allow-list", () => {
  it("keeps field names, counts and lengths", () => {
    const { meta, dropped } = sanitizeAuditMeta({
      fields: ["phone", "leadPersonId", "phone"],
      count: 3,
      matterCount: 2,
      noteLength: 140,
    });
    expect(meta).toEqual({ fields: ["phone", "leadPersonId"], count: 3, matterCount: 2, noteLength: 140 });
    expect(dropped).toEqual([]);
  });

  it("drops free text, values and unknown keys and reports only the key names", () => {
    const { meta, dropped } = sanitizeAuditMeta({
      name: "Βόρτυπ Α.Ε.",
      note: "confidential note text",
      fields: ["phone", "a value with spaces"],
      amountCents: 12000,
      count: -1,
      stepCount: 1.5,
      archived: true,
      "free text key": 1,
    });
    expect(meta).toEqual({});
    expect(dropped).toEqual(["name", "note", "fields", "amountCents", "count", "stepCount", "archived", "<invalid key>"]);
    expect(JSON.stringify(dropped)).not.toContain("Βόρτυπ");
  });

  it("refuses a field list longer than the limit", () => {
    const fields = Array.from({ length: MAX_META_FIELDS + 1 }, (_, i) => `f${i}`);
    expect(sanitizeAuditMeta({ fields }).meta).toEqual({});
    expect(sanitizeAuditMeta({ fields: fields.slice(0, MAX_META_FIELDS) }).meta.fields).toHaveLength(MAX_META_FIELDS);
  });

  it("returns an empty object when there is no meta", () => {
    expect(sanitizeAuditMeta(undefined)).toEqual({ meta: {}, dropped: [] });
  });
});

describe("audit cursor", () => {
  const position = { at: "2026-12-14T07:00:00.123456Z", id: "00000000-0000-4000-8000-000000000042" };

  it("round-trips the microsecond instant and the id", () => {
    expect(decodeAuditCursor(encodeAuditCursor(position))).toEqual(position);
  });

  it.each([
    ["not base64 json", "%%%"],
    ["millisecond precision", encodeAuditCursor({ ...position, at: "2026-12-14T07:00:00.123Z" })],
    ["impossible date", encodeAuditCursor({ ...position, at: "2026-13-45T07:00:00.123456Z" })],
    ["non-uuid id", encodeAuditCursor({ ...position, id: "1; drop table audit_log" })],
    ["missing members", Buffer.from("{}").toString("base64url")],
    ["json null", Buffer.from("null").toString("base64url")],
  ])("rejects a cursor with %s as 400 pagination.invalid-cursor", (_label, cursor) => {
    try {
      decodeAuditCursor(cursor);
      expect.unreachable("the cursor was accepted");
    } catch (err) {
      expect(err).toBeInstanceOf(AppError);
      expect((err as AppError).status).toBe(400);
      expect((err as AppError).code).toBe("pagination.invalid-cursor");
    }
  });
});

describe("audit entry validation", () => {
  it("maps an entry to a row with ids, IP, request id and sanitised meta", () => {
    const { row, droppedMeta } = toAuditRow(entry({ meta: { fields: ["phone"], note: "free text" } }));
    expect(row).toEqual({
      practiceId: PRACTICE,
      actorPersonId: PERSON,
      action: "update",
      entityType: "client",
      entityId: CLIENT,
      clientId: CLIENT,
      matterId: null,
      ip: "198.51.100.7",
      requestId: "7f1d2c3b-0000-4000-8000-000000000001",
      meta: { fields: ["phone"] },
    });
    expect(droppedMeta).toEqual(["note"]);
  });

  it("keeps a null actor for the system and stores no IP or request id that is not one", () => {
    const { row } = toAuditRow(entry({ actorPersonId: null, ip: "Νίκος", requestId: "a request id with spaces" }));
    expect(row.actorPersonId).toBeNull();
    expect(row.ip).toBeNull();
    expect(row.requestId).toBeNull();
  });

  it.each([
    ["practiceId", { practiceId: "not-a-uuid" }],
    ["actorPersonId", { actorPersonId: "Νίκος Παπαδάκης" }],
    ["entityId", { entityId: "Βόρτυπ" }],
    ["clientId", { clientId: "x" }],
    ["matterId", { matterId: "Φ-2026/041" }],
    ["action", { action: "rename" as AuditEntry["action"] }],
    ["entityType", { entityType: "Client card of Βόρτυπ" }],
  ])("rejects an invalid %s without echoing its value", (member, over) => {
    const run = () => toAuditRow(entry(over as Partial<AuditEntry>));
    expect(run).toThrow(AuditEntryError);
    expect(run).toThrow(`${member} is invalid`);
    try {
      run();
    } catch (err) {
      expect((err as Error).message).not.toMatch(/Βόρτυπ|Νίκος|Φ-2026/);
    }
  });
});

describe("Postgres recorder (fake handle)", () => {
  function fakeDb(onValues: (row: unknown) => Promise<void>): Db {
    return { insert: () => ({ values: onValues }) } as unknown as Db;
  }

  it("inserts the prepared row", async () => {
    const rows: unknown[] = [];
    await new PgAuditRecorder().record(
      fakeDb(async (row) => {
        rows.push(row);
      }),
      entry({ meta: { count: 1 } }),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ action: "update", meta: { count: 1 } });
  });

  it("never swallows an insert error: it throws 500 audit.unavailable with the original error as cause", async () => {
    const boom = new Error("connection terminated");
    const recorder = new PgAuditRecorder();
    const failing = recorder.record(
      fakeDb(async () => {
        throw boom;
      }),
      entry(),
    );
    await expect(failing).rejects.toBeInstanceOf(AppError);
    await expect(failing).rejects.toMatchObject({ status: 500, code: "audit.unavailable", cause: boom });
  });

  it("fails closed on a malformed entry without touching the database", async () => {
    let touched = false;
    const recorder = new PgAuditRecorder();
    const failing = recorder.record(
      fakeDb(async () => {
        touched = true;
      }),
      entry({ entityId: "not-a-uuid" }),
    );
    await expect(failing).rejects.toMatchObject({ status: 500, code: "audit.unavailable" });
    expect(touched).toBe(false);
  });

  it("logs dropped meta keys by name, never their values", async () => {
    const warnings: Array<{ obj: object; msg: string }> = [];
    const recorder = new PgAuditRecorder({ warn: (obj, msg) => warnings.push({ obj, msg }) });
    await recorder.record(
      fakeDb(async () => {}),
      entry({ meta: { title: "Αγωγή αποζημίωσης" } }),
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.obj).toMatchObject({ droppedMetaKeys: ["title"] });
    expect(JSON.stringify(warnings)).not.toContain("Αγωγή");
  });
});

describe("retention bound", () => {
  it("accepts 24 months or more", () => {
    expect(() => assertRetentionMonths(24)).not.toThrow();
    expect(() => assertRetentionMonths(36)).not.toThrow();
  });

  it.each([23, 0, -1, 24.5, Number.NaN])("refuses %s months, which the delete trigger could not honour", (months) => {
    expect(() => assertRetentionMonths(months)).toThrow(RangeError);
  });

  it("refuses a short retention before any query", async () => {
    const untouched = new Proxy({}, {
      get() {
        throw new Error("the database was used");
      },
    }) as Db;
    await expect(purgeAuditLog(untouched, 12)).rejects.toBeInstanceOf(RangeError);
  });
});

describe("viewer entry mapping", () => {
  it("serialises the instant as ISO and keeps ids and meta", () => {
    const at = new Date("2026-12-14T07:00:00.123Z");
    expect(
      toAuditListEntry({
        id: CLIENT,
        practiceId: PRACTICE,
        at,
        atMicro: "2026-12-14T07:00:00.123456Z",
        actorPersonId: null,
        actorName: null,
        action: "delete",
        entityType: "client",
        entityId: CLIENT,
        clientId: CLIENT,
        matterId: null,
        ip: null,
        requestId: null,
        meta: { matterCount: 2 },
      }),
    ).toEqual({
      id: CLIENT,
      at: "2026-12-14T07:00:00.123Z",
      actorPersonId: null,
      actorName: null,
      action: "delete",
      entityType: "client",
      entityId: CLIENT,
      clientId: CLIENT,
      matterId: null,
      ip: null,
      requestId: null,
      meta: { matterCount: 2 },
    });
  });
});
