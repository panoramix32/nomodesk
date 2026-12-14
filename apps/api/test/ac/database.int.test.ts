// Wave 0 acceptance tests of the migrated schema: tenant column on every business table, an idempotent migrate
// entrypoint, and the immutability and retention guards of audit_log. They run against the worker schema that
// test/setup/db.ts migrates; direct SQL stands in for routes that belong to later waves.
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { adminPool } from "../helpers/index.js";

const apiDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

async function newPracticeId(): Promise<string> {
  const { rows } = await adminPool().query<{ id: string }>(
    "insert into practices (name) values ($1) returning id",
    ["Γραφείο δοκιμών"],
  );
  return (rows[0] as { id: string }).id;
}

describe("AC-DATA-1: tenant column on every business table", () => {
  it("AC-DATA-1: each table except practices, auth_* and the migration journal has a NOT NULL practice_id referencing practices(id)", async () => {
    const db = adminPool();
    const { rows: tables } = await db.query<{ name: string }>(
      `select c.relname as name
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = current_schema() and c.relkind in ('r', 'p')
        order by c.relname`,
    );
    const names = tables.map((t) => t.name);
    expect(names).toContain("practices");
    expect(names.length).toBeGreaterThan(5);

    const business = names.filter(
      (name) => name !== "practices" && !name.startsWith("auth_") && !name.startsWith("__drizzle"),
    );
    expect(business.length).toBeGreaterThan(5);

    const problems: string[] = [];
    for (const table of business) {
      const { rows } = await db.query<{ not_null: boolean; references_practices: boolean }>(
        `select a.attnotnull as not_null,
                exists (
                  select 1 from pg_constraint k
                   where k.conrelid = c.oid and k.contype = 'f'
                     and k.conkey = array[a.attnum]
                     and k.confrelid = (select oid from pg_class where relname = 'practices'
                                           and relnamespace = c.relnamespace)
                     and k.confkey = array[(select attnum from pg_attribute
                                              where attrelid = k.confrelid and attname = 'id')]
                ) as references_practices
           from pg_class c
           join pg_namespace n on n.oid = c.relnamespace
           join pg_attribute a on a.attrelid = c.oid and a.attname = 'practice_id' and not a.attisdropped
          where n.nspname = current_schema() and c.relname = $1`,
        [table],
      );
      if (rows.length === 0) problems.push(`${table}: no practice_id column`);
      else {
        if (!rows[0]?.not_null) problems.push(`${table}: practice_id is nullable`);
        if (!rows[0]?.references_practices) problems.push(`${table}: practice_id does not reference practices(id)`);
      }
    }
    expect(problems).toEqual([]);
  });
});

async function schemaShape(): Promise<{ tables: string[]; columns: string[]; journalRows: number }> {
  const db = adminPool();
  const tables = await db.query<{ name: string }>(
    "select table_name as name from information_schema.tables where table_schema = current_schema() order by 1",
  );
  const columns = await db.query<{ c: string }>(
    `select table_name || '.' || column_name || ':' || data_type || ':' || is_nullable as c
       from information_schema.columns where table_schema = current_schema() order by 1`,
  );
  const journal = await db.query<{ n: string }>('select count(*)::text as n from "__drizzle_migrations"');
  return {
    tables: tables.rows.map((r) => r.name),
    columns: columns.rows.map((r) => r.c),
    journalRows: Number(journal.rows[0]?.n),
  };
}

function runMigrateEntrypoint(): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--conditions=@nomodesk/source", "--import", "tsx", "src/migrate.ts"], {
      cwd: apiDir,
      env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", DATABASE_URL: process.env.DATABASE_URL ?? "" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.once("error", reject);
    child.once("exit", (code) => resolve({ code, output }));
  });
}

describe("AC-DATA-2: migrating twice", () => {
  it("AC-DATA-2: the migrate entrypoint run on a fully migrated database exits 0 and changes no table or column", async () => {
    const before = await schemaShape();
    expect(before.tables.length).toBeGreaterThan(5);
    expect(before.journalRows).toBeGreaterThan(0);

    const result = await runMigrateEntrypoint();
    expect(result.code, result.output).toBe(0);

    const after = await schemaShape();
    expect(after.tables).toEqual(before.tables);
    expect(after.columns).toEqual(before.columns);
    expect(after.journalRows).toBe(before.journalRows);
  }, 60_000);
});

describe("AC-AUDIT-1: audit_log rows are immutable", () => {
  it("AC-AUDIT-1: an UPDATE of an existing row raises an error and leaves the row unchanged", async () => {
    const db = adminPool();
    const practiceId = await newPracticeId();
    const { rows } = await db.query<{ id: string }>(
      "insert into audit_log (practice_id, action, entity_type) values ($1, 'view', 'today') returning id",
      [practiceId],
    );
    const rowId = (rows[0] as { id: string }).id;

    await expect(db.query("update audit_log set action = 'changed' where id = $1", [rowId])).rejects.toThrow();

    const after = await db.query<{ action: string; entity_type: string }>(
      "select action, entity_type from audit_log where id = $1",
      [rowId],
    );
    expect(after.rows).toEqual([{ action: "view", entity_type: "today" }]);
  });
});

describe("AC-AUDIT-2: audit_log retention", () => {
  it("AC-AUDIT-2: a 23-month-old row cannot be deleted and a 25-month-old row can (database clock)", async () => {
    const db = adminPool();
    const practiceId = await newPracticeId();
    const cases: Array<{ age: string; deletable: boolean }> = [
      { age: "23 months", deletable: false },
      { age: "25 months", deletable: true },
    ];
    for (const c of cases) {
      const { rows } = await db.query<{ id: string }>(
        `insert into audit_log (practice_id, action, entity_type, at)
         values ($1, 'view', 'today', now() - $2::interval) returning id`,
        [practiceId, c.age],
      );
      const rowId = (rows[0] as { id: string }).id;

      const attempt = db.query("delete from audit_log where id = $1", [rowId]);
      if (c.deletable) await expect(attempt, `${c.age}: delete succeeds`).resolves.toBeDefined();
      else await expect(attempt, `${c.age}: delete refused`).rejects.toThrow();

      const remaining = await db.query("select 1 from audit_log where id = $1", [rowId]);
      expect(remaining.rowCount, `${c.age}: row ${c.deletable ? "gone" : "still exists"}`).toBe(c.deletable ? 0 : 1);
    }
  });
});
