// What the deploy-time migration prints when a migration fails: the migration tag, the statement number and the
// SQLSTATE, plus the allow-listed error; never the statement text, its parameters or pg's message and detail.
import { readFileSync } from "node:fs";
import path from "node:path";
import { DrizzleQueryError } from "drizzle-orm";
import pg from "pg";
import { describe, expect, it } from "vitest";
import { describeMigrationError, locateMigrationFailure, MIGRATIONS_FOLDER, migrateCli, migrationFailureReport } from "./migrate.js";

const MARKER = "MARKER-ΑΛΦΑ";

function statementsOf(tag: string): string[] {
  return readFileSync(path.join(MIGRATIONS_FOLDER, `${tag}.sql`), "utf8").split("--> statement-breakpoint");
}

function failedStatement(query: string, code: string): DrizzleQueryError {
  const cause = new pg.DatabaseError(`relation "x" already exists ${MARKER}`, 1, "error");
  Object.assign(cause, { code, detail: `Key (name)=(${MARKER}) already exists.`, table: "clients", severity: "ERROR" });
  return new DrizzleQueryError(query, [MARKER], cause);
}

function captured() {
  const out: string[] = [];
  const err: string[] = [];
  return { out, err, console: { log: (s: string) => out.push(s), error: (s: string) => err.push(s) } };
}

describe("migration failure report", () => {
  it("names the migration tag, the statement number and the SQLSTATE, never the statement or a value", () => {
    const statements = statementsOf("0000_init");
    const third = statements[2] as string;
    const err = failedStatement(third, "42P07");

    expect(locateMigrationFailure(err)).toEqual({ tag: "0000_init", statement: 3, statements: statements.length });
    const report = migrationFailureReport(err).join("\n");
    expect(report).toContain(`migration failed: 0000_init, statement 3 of ${statements.length}, SQLSTATE 42P07`);
    expect(report).toContain('"type":"DrizzleQueryError"');
    expect(report).toContain('"table":"clients"');
    expect(report).not.toContain(MARKER);
    expect(report).not.toContain(third.trim().slice(0, 40));
    expect(report).not.toMatch(/already exists|Failed query|params/);
  });

  it("reports an error outside any migration statement without a location", () => {
    const report = migrationFailureReport(Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:5432"), { code: "ECONNREFUSED" }));
    expect(report[0]).toBe("migration failed");
    expect(report.join("\n")).toContain('"code":"ECONNREFUSED"');
    expect(locateMigrationFailure(failedStatement(`select '${MARKER}'`, "22012"))).toBeNull();
  });

  it("finds the timeout SQLSTATE on the cause of drizzle's query error", () => {
    expect(describeMigrationError(failedStatement("select 1", "55P03"))).toMatch(/lock_timeout/);
    expect(describeMigrationError(failedStatement("select 1", "57014"))).toMatch(/statement_timeout/);
    const report = migrationFailureReport(failedStatement("select 1", "55P03"));
    expect(report[1]).toMatch(/lock_timeout/);
  });
});

describe("migration failure report: stack frames", () => {
  it("never prints a statement line that looks like a stack frame", () => {
    const query = `INSERT INTO probe (name) SELECT 'x
    at LEAKSQL (/app/x.js:1:1)
    at LEAKSQL2 (file:///app/y.js:2:3)';`;
    const report = migrationFailureReport(failedStatement(query, "23505")).join("\n");
    expect(report).not.toMatch(/LEAKSQL|\/app\/x\.js|\/app\/y\.js/);
    expect(report).toContain("SQLSTATE 23505");
  });
});

describe("migrateCli", () => {
  it("prints the safe report on stderr and answers exit code 1 when a migration fails", async () => {
    const io = captured();
    const statements = statementsOf("0000_init");
    const code = await migrateCli(async () => {
      throw failedStatement(statements[0] as string, "42P07");
    }, io.console);
    expect(code).toBe(1);
    expect(io.out).toEqual([]);
    expect(io.err[0]).toBe(`migration failed: 0000_init, statement 1 of ${statements.length}, SQLSTATE 42P07`);
    expect(io.err.join("\n")).not.toContain(MARKER);
  });

  it("prints a thrown string as its kind only", async () => {
    const io = captured();
    expect(await migrateCli(() => Promise.reject(MARKER), io.console)).toBe(1);
    expect(io.err.join("\n")).not.toContain(MARKER);
    expect(io.err.join("\n")).toContain('"type":"string"');
  });

  it("answers 0 and says so when the migrations apply", async () => {
    const io = captured();
    expect(await migrateCli(async () => undefined, io.console)).toBe(0);
    expect(io.out).toEqual(["migrations applied"]);
    expect(io.err).toEqual([]);
  });
});
