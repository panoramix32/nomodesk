import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { describeMigrationError, MIGRATIONS_FOLDER, migrationClientConfig, timeoutMs } from "../migrate.js";

describe("timeoutMs", () => {
  it("returns the fallback when the variable is unset or empty", () => {
    expect(timeoutMs("X", 5000, {})).toBe(5000);
    expect(timeoutMs("X", 5000, { X: "" })).toBe(5000);
    expect(timeoutMs("X", 5000, { X: "   " })).toBe(5000);
  });

  it("reads a positive integer", () => {
    expect(timeoutMs("X", 5000, { X: "1800000" })).toBe(1_800_000);
  });

  it("refuses anything else", () => {
    for (const bad of ["0", "-1", "1.5", "5s", "abc"]) {
      expect(() => timeoutMs("X", 5000, { X: bad })).toThrow(/positive integer/);
    }
  });
});

describe("migrationClientConfig", () => {
  it("uses the URL when one is given and sets both timeouts", () => {
    const config = migrationClientConfig("postgres://u:p@h:1/db", {}, {});
    expect(config.connectionString).toBe("postgres://u:p@h:1/db");
    expect(config.lock_timeout).toBe(5000);
    expect(config.statement_timeout).toBe(600_000);
    expect(config.application_name).toBe("migrate");
  });

  it("treats an empty URL as unset so the PG* variables apply", () => {
    expect(migrationClientConfig("", {}, {})).not.toHaveProperty("connectionString");
    expect(migrationClientConfig("  ", {}, {})).not.toHaveProperty("connectionString");
    expect(migrationClientConfig(undefined, {}, {})).not.toHaveProperty("connectionString");
  });

  it("takes timeouts from the environment, explicit options first", () => {
    const env = { MIGRATION_LOCK_TIMEOUT_MS: "100", MIGRATION_STATEMENT_TIMEOUT_MS: "200" };
    expect(migrationClientConfig("", {}, env)).toMatchObject({ lock_timeout: 100, statement_timeout: 200 });
    expect(migrationClientConfig("", { lockTimeoutMs: 7, statementTimeoutMs: 8 }, env)).toMatchObject({
      lock_timeout: 7,
      statement_timeout: 8,
    });
  });
});

describe("describeMigrationError", () => {
  it("explains lock and statement timeouts", () => {
    expect(describeMigrationError({ code: "55P03" })).toMatch(/lock_timeout/);
    expect(describeMigrationError({ code: "57014" })).toMatch(/statement_timeout/);
  });

  it("returns null for other errors", () => {
    expect(describeMigrationError(new Error("x"))).toBeNull();
    expect(describeMigrationError(null)).toBeNull();
  });
});

describe("migration files", () => {
  const sqlFiles = readdirSync(MIGRATIONS_FOLDER).filter((f) => f.endsWith(".sql"));
  const initial = readFileSync(path.join(MIGRATIONS_FOLDER, "0000_init.sql"), "utf8");

  it("ship one initial migration listed in the journal", () => {
    expect(existsSync(path.join(MIGRATIONS_FOLDER, "meta", "_journal.json"))).toBe(true);
    const journal = JSON.parse(readFileSync(path.join(MIGRATIONS_FOLDER, "meta", "_journal.json"), "utf8")) as {
      entries: { tag: string }[];
    };
    expect(journal.entries.map((e) => e.tag)).toEqual(["0000_init"]);
    expect(sqlFiles).toEqual(["0000_init.sql"]);
  });

  it("never qualify a name with a schema", () => {
    expect(initial).not.toMatch(/"public"\./);
    expect(initial).not.toMatch(/\bpublic\./);
  });

  it("make the template step positions unique and deferrable", () => {
    expect(initial).toMatch(
      /CONSTRAINT "template_steps_template_position_key" UNIQUE\("template_id","position"\) DEFERRABLE INITIALLY DEFERRED/,
    );
  });

  it("create the partial unique index for quick events", () => {
    expect(initial).toMatch(
      /CREATE UNIQUE INDEX "events_quick_unique_idx" ON "events" USING btree \("source_action_id","author_person_id","occurred_on"\) WHERE source = 'quick'/,
    );
  });

  it("guard audit_log against updates and young deletes on the database clock", () => {
    expect(initial).toMatch(/CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log FOR EACH ROW/);
    expect(initial).toMatch(/CREATE TRIGGER audit_log_retention_delete BEFORE DELETE ON audit_log FOR EACH ROW/);
    expect(initial).toMatch(/OLD\.at > now\(\) - interval '24 months'/);
  });

  it("separate every statement with a breakpoint", () => {
    const statements = initial.split("--> statement-breakpoint");
    for (const statement of statements) {
      const code = statement
        .split("\n")
        .filter((l) => !l.trim().startsWith("--"))
        .join("\n")
        .trim();
      expect(code.length, statement).toBeGreaterThan(0);
    }
  });
});
