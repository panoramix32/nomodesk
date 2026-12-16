import { getTableName, is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { inList, sqlList } from "./enums.js";
import * as schema from "./index.js";

const isTable = (v: unknown): v is PgTable => typeof v === "object" && v !== null && is(v, PgTable);
const tables: PgTable[] = (Object.values(schema) as unknown[]).filter(isTable);
const byName = new Map(tables.map((t) => [getTableName(t), t]));
const unscoped = (name: string) => name === "practices" || name.startsWith("auth_");

describe("v1 data model", () => {
  it("exports the 25 tables of the spec under their contract names", () => {
    expect(Object.entries(schema as Record<string, unknown>).filter(([, v]) => isTable(v)).map(([k]) => k).sort()).toEqual(
      [
        "actions",
        "attachments",
        "auditLog",
        "authAccount",
        "authSession",
        "authUser",
        "authVerification",
        "calendarFeeds",
        "categories",
        "chains",
        "clients",
        "eventLinks",
        "events",
        "idempotencyKeys",
        "invoices",
        "matterAnchorDates",
        "matterCounters",
        "matterPeople",
        "matters",
        "payments",
        "people",
        "practices",
        "templateAnchors",
        "templateSteps",
        "templates",
      ].sort(),
    );
  });

  it("gives every business table a not-null practice_id referencing practices", () => {
    const business = tables.filter((t) => !unscoped(getTableName(t)));
    expect(business).toHaveLength(20);
    for (const table of business) {
      const config = getTableConfig(table);
      const column = config.columns.find((c) => c.name === "practice_id");
      expect(column, config.name).toBeDefined();
      expect(column?.notNull, config.name).toBe(true);
      const fk = config.foreignKeys.find((f) => f.reference().columns.some((c) => c.name === "practice_id"));
      expect(fk && getTableName(fk.reference().foreignTable), config.name).toBe("practices");
    }
  });

  it("keeps practice_id off the practices and auth tables", () => {
    for (const table of tables.filter((t) => unscoped(getTableName(t)))) {
      expect(getTableConfig(table).columns.map((c) => c.name)).not.toContain("practice_id");
    }
  });

  it("gives audit_log no foreign key besides its practice", () => {
    const fks = getTableConfig(schema.auditLog).foreignKeys;
    expect(fks.map((f) => getTableName(f.reference().foreignTable))).toEqual(["practices"]);
  });

  it("stores only a hash for calendar feeds, never the token", () => {
    const config = getTableConfig(schema.calendarFeeds);
    const names = config.columns.map((c) => c.name);
    expect(names).toContain("token_hash");
    expect(names.filter((n) => /token/.test(n))).toEqual(["token_hash"]);
    expect(config.checks.map((c) => c.name)).toContain("calendar_feeds_token_hash_check");
  });

  it("declares the partial unique index for quick events", () => {
    const index = getTableConfig(schema.events).indexes.find((i) => i.config.name === "events_quick_unique_idx");
    expect(index?.config.unique).toBe(true);
    expect(index?.config.where).toBeDefined();
  });

  it("uses timestamptz for every instant column", () => {
    for (const table of tables) {
      for (const column of getTableConfig(table).columns) {
        if (column.columnType === "PgTimestamp") {
          expect(column.getSQLType(), `${getTableName(table)}.${column.name}`).toBe("timestamp with time zone");
        }
      }
    }
  });

  it("makes auth_session.token unique", () => {
    const token = getTableConfig(schema.authSession).columns.find((c) => c.name === "token");
    expect(token?.isUnique).toBe(true);
  });

  it("looks tables up by their SQL names", () => {
    expect(byName.get("audit_log")).toBe(schema.auditLog);
    expect(byName.get("template_steps")).toBe(schema.templateSteps);
  });
});

describe("enumeration checks", () => {
  it("renders a quoted SQL list", () => {
    expect(sqlList(["open", "done"])).toBe("('open', 'done')");
  });

  it("refuses keys that are not plain identifiers", () => {
    expect(() => sqlList(["ok", "bad'; drop table x; --"])).toThrow(/not a plain identifier/);
    expect(() => sqlList([])).toThrow(/at least one/);
  });

  it("builds an in-list expression for a column", () => {
    expect(inList(schema.events.kind, ["note"]).queryChunks.length).toBeGreaterThan(0);
  });

  it("keeps the event kinds of the spec", () => {
    expect([...schema.eventKinds]).toEqual([
      "note",
      "call",
      "meeting",
      "office_visit",
      "drafting",
      "opinion",
      "service",
      "document_received",
      "filing",
    ]);
  });
});
