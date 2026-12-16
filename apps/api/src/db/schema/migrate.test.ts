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

/** The follow-up migration of wave 3 (SPEC §3, ADR-26). */
const FOLLOW_UP = "0001_links_order_chain_matter";
/** The follow-up migration of wave 4: idempotency_keys and nothing else (SPEC §3, ADR-37). */
const IDEMPOTENCY = "0002_idempotency_keys";

describe("migration files", () => {
  const sqlFiles = readdirSync(MIGRATIONS_FOLDER).filter((f) => f.endsWith(".sql"));
  const initial = readFileSync(path.join(MIGRATIONS_FOLDER, "0000_init.sql"), "utf8");
  const followUp = readFileSync(path.join(MIGRATIONS_FOLDER, `${FOLLOW_UP}.sql`), "utf8");
  const idempotency = readFileSync(path.join(MIGRATIONS_FOLDER, `${IDEMPOTENCY}.sql`), "utf8");

  it("ship the initial migration and the follow-ups of waves 3 and 4, all listed in the journal", () => {
    expect(existsSync(path.join(MIGRATIONS_FOLDER, "meta", "_journal.json"))).toBe(true);
    const journal = JSON.parse(readFileSync(path.join(MIGRATIONS_FOLDER, "meta", "_journal.json"), "utf8")) as {
      entries: { tag: string }[];
    };
    expect(journal.entries.map((e) => e.tag)).toEqual(["0000_init", FOLLOW_UP, IDEMPOTENCY]);
    expect(sqlFiles).toEqual(["0000_init.sql", `${FOLLOW_UP}.sql`, `${IDEMPOTENCY}.sql`]);
  });

  it("never qualify a name with a schema", () => {
    for (const file of [initial, followUp, idempotency]) {
      expect(file).not.toMatch(/"public"\./);
      expect(file).not.toMatch(/\bpublic\./);
    }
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
    const statements = [initial, followUp, idempotency].flatMap((file) => file.split("--> statement-breakpoint"));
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

describe("the follow-up migration 0001", () => {
  const text = readFileSync(path.join(MIGRATIONS_FOLDER, `${FOLLOW_UP}.sql`), "utf8");
  /** The statements without their comment lines, in file order. */
  const statements = text
    .split("--> statement-breakpoint")
    .map((s) => s.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n").trim());
  const indexOf = (pattern: RegExp) => statements.findIndex((s) => pattern.test(s));

  it("runs the pre-check of steps on a chain of another matter first, and stops without repairing anything", () => {
    expect(indexOf(/^DO \$\$/)).toBe(0);
    const check = statements[0] as string;
    expect(check).toMatch(/JOIN chains c ON c\.id = a\.chain_id/);
    expect(check).toMatch(/WHERE a\.matter_id <> c\.matter_id/);
    expect(check).toMatch(/RAISE EXCEPTION/);
    expect(check).toMatch(/ERRCODE = '23503', CONSTRAINT = 'actions_chain_matter_fk', TABLE = 'actions'/);
    expect(check).not.toMatch(/\b(UPDATE|DELETE)\b/i);
  });

  it("adds the column with a default before the backfill numbers the links per entry in id order", () => {
    const column = indexOf(/ADD COLUMN "position" integer DEFAULT 0 NOT NULL/);
    const backfill = indexOf(/^UPDATE "event_links"/);
    expect(column).toBeGreaterThan(0);
    expect(backfill).toBe(column + 1);
    expect(statements[backfill]).toMatch(/row_number\(\) OVER \(PARTITION BY event_id ORDER BY id\) - 1/);
  });

  it("adds each constraint NOT VALID and validates it in the next statement", () => {
    for (const name of ["event_links_position_check", "actions_chain_matter_fk"]) {
      const added = indexOf(new RegExp(`ADD CONSTRAINT "${name}" .* NOT VALID;`));
      expect(added, name).toBeGreaterThan(0);
      expect(statements[added + 1], name).toMatch(new RegExp(`VALIDATE CONSTRAINT "${name}"`));
    }
  });

  it("adds the unique (id, matter_id) on chains before the composite foreign key that targets it, with cascade", () => {
    const unique = indexOf(/ADD CONSTRAINT "chains_id_matter_key" UNIQUE USING INDEX "chains_id_matter_key"/);
    const foreign = indexOf(/FOREIGN KEY \("chain_id","matter_id"\) REFERENCES "chains"\("id","matter_id"\) ON DELETE cascade/);
    expect(unique).toBeGreaterThan(0);
    expect(foreign).toBeGreaterThan(unique);
  });

  it("drops, renames and retypes nothing", () => {
    expect(text).not.toMatch(/\b(DROP|RENAME)\b/i);
    expect(text).not.toMatch(/ALTER COLUMN .* TYPE/i);
  });
});

describe("the follow-up migration 0002", () => {
  const text = readFileSync(path.join(MIGRATIONS_FOLDER, `${IDEMPOTENCY}.sql`), "utf8");
  /** The file without its comment lines. */
  const code = text
    .split("\n")
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n");

  it("creates idempotency_keys and alters no table that existed before", () => {
    expect(code.match(/CREATE TABLE "[a-z_]+"/g)).toEqual(['CREATE TABLE "idempotency_keys"']);
    const altered = code.match(/ALTER TABLE "?[a-z_]+"?/g) ?? [];
    expect(altered.length).toBeGreaterThan(0);
    for (const statement of altered) expect(statement).toBe('ALTER TABLE "idempotency_keys"');
    expect(code).not.toMatch(/\b(DROP|RENAME)\b/i);
    expect(code).not.toMatch(/ALTER COLUMN/i);
  });

  it("cascades the stored answer from its entry", () => {
    expect(code).toMatch(/FOREIGN KEY \("event_id"\) REFERENCES "events"\("id"\) ON DELETE cascade/);
  });

  it("adds the completeness check as a deferred constraint trigger that re-reads the row and raises 23514", () => {
    expect(code).toMatch(
      /CREATE CONSTRAINT TRIGGER idempotency_keys_complete AFTER INSERT OR UPDATE ON idempotency_keys DEFERRABLE INITIALLY DEFERRED FOR EACH ROW/,
    );
    expect(code).toMatch(/FROM %I\.%I WHERE id = \$1/);
    expect(code).toMatch(/IF incomplete IS NULL THEN\s+RETURN NULL;/);
    expect(code).toMatch(/ERRCODE = '23514', CONSTRAINT = 'idempotency_keys_complete'/);
  });
});
