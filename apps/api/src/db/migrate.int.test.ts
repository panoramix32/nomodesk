// A migration that fails on a real database: drizzle's error is located by migration tag and statement number, and the
// report carries the SQLSTATE but not the statement text or the literal value it contained. The broken migration
// lives in a temporary folder outside the repository and runs on a schema of its own, dropped afterwards.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { locateMigrationFailure, migrationFailureReport, runMigrations } from "./migrate.js";

const MARKER = "MARKER-ΒΗΤΑ client@example.test";
const schema = `${process.env.FORGE_TEST_SCHEMA || "forge_w1"}_brokenmig`;
const folder = mkdtempSync(path.join(os.tmpdir(), "nomodesk-broken-migration-"));

function schemaUrl(): string {
  const url = new URL(process.env.DATABASE_URL ?? "");
  url.searchParams.set("options", `-c search_path=${schema}`);
  return url.toString();
}

async function admin<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

afterAll(async () => {
  await admin((c) => c.query(`drop schema if exists "${schema}" cascade`));
  rmSync(folder, { recursive: true, force: true });
});

describe("a failing migration on the database", () => {
  it("is reported by tag, statement number and SQLSTATE without the statement or its value", async () => {
    mkdirSync(path.join(folder, "meta"));
    writeFileSync(
      path.join(folder, "meta", "_journal.json"),
      JSON.stringify({ version: "7", dialect: "postgresql", entries: [{ idx: 0, version: "7", when: 1, tag: "0000_broken", breakpoints: true }] }),
    );
    writeFileSync(
      path.join(folder, "0000_broken.sql"),
      [
        "CREATE TABLE probe (name text UNIQUE);",
        `INSERT INTO probe (name) VALUES ('${MARKER}\n    at LEAKSQL (/app/x.js:1:1)\n    at LEAKSQL2 (file:///app/y.js:2:3)');`,
        `INSERT INTO probe (name) SELECT '${MARKER}\n    at LEAKSQL (/app/x.js:1:1)\n    at LEAKSQL2 (file:///app/y.js:2:3)';`,
      ].join("\n--> statement-breakpoint\n"),
    );
    await admin(async (c) => {
      await c.query(`drop schema if exists "${schema}" cascade`);
      await c.query(`create schema "${schema}"`);
    });

    const err = await runMigrations(schemaUrl(), { migrationsFolder: folder }).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).not.toBeNull();
    expect(locateMigrationFailure(err, folder)).toEqual({ tag: "0000_broken", statement: 3, statements: 3 });
    const report = migrationFailureReport(err, folder).join("\n");
    expect(report).toContain("migration failed: 0000_broken, statement 3 of 3, SQLSTATE 23505");
    expect(report).toContain('"constraint":"probe_name_key"');
    for (const term of ["MARKER", "ΒΗΤΑ", "client@example", "INSERT INTO", "already exists", "LEAKSQL", "/app/x.js", "/app/y.js"]) expect(report).not.toContain(term);
  });
});
