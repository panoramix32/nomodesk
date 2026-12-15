// Applies the drizzle migrations in apps/api/drizzle/ (src/db/migrate.ts and dist/db/migrate.js both resolve
// ../../drizzle). Used by the deploy CLI (src/migrate.ts -> dist/migrate.js), the integration-test setup and e2e.
//
// Per-schema bookkeeping: drizzle's journal table (__drizzle_migrations) is kept in the connection's current schema
// (the first schema of search_path that exists), not in drizzle's default "drizzle" schema. Integration tests run one
// schema per vitest worker through `options=-c search_path=<schema>,public`; a shared journal would make every worker
// after the first believe the tables already exist. In production current_schema() is public.
//
// Timeouts (stack-api, DEP-3): lock_timeout makes a migration give up instead of stalling live traffic behind an
// ACCESS EXCLUSIVE lock; statement_timeout bounds a rewrite or scan. Defaults match deploy/deploy.sh.
//
// A failure is reported without the statement text or any value (SPEC §11): drizzle's error carries the SQL of the
// failing statement and pg's message and detail can carry row values. The operator gets the migration tag, the
// statement number within it, the SQLSTATE and the allow-listed error (lib/safe-error.ts).
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { safeError } from "../lib/safe-error.js";

export const MIGRATIONS_FOLDER = fileURLToPath(new URL("../../drizzle", import.meta.url));
export const MIGRATIONS_TABLE = "__drizzle_migrations";

export interface MigrateOptions {
  lockTimeoutMs?: number;
  statementTimeoutMs?: number;
  migrationsFolder?: string;
}

/** A positive integer of milliseconds from the environment, or the default; an empty value counts as unset. */
export function timeoutMs(name: string, fallback: number, env: NodeJS.ProcessEnv = process.env): number {
  const raw = env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  if (!/^[1-9][0-9]*$/.test(raw.trim())) {
    throw new Error(`${name} must be a positive integer of milliseconds (got "${raw}")`);
  }
  return Number(raw.trim());
}

/**
 * node-postgres client options for the migration connection. An empty or blank `databaseUrl` counts as unset, so the
 * driver falls back to PGHOST/PGPORT/PGUSER/PGPASSWORD/PGDATABASE (production compose); a URL is never built from
 * the password.
 */
export function migrationClientConfig(
  databaseUrl: string | undefined,
  options: MigrateOptions = {},
  env: NodeJS.ProcessEnv = process.env,
): pg.ClientConfig {
  const url = databaseUrl?.trim();
  return {
    ...(url ? { connectionString: url } : {}),
    lock_timeout: options.lockTimeoutMs ?? timeoutMs("MIGRATION_LOCK_TIMEOUT_MS", 5_000, env),
    statement_timeout: options.statementTimeoutMs ?? timeoutMs("MIGRATION_STATEMENT_TIMEOUT_MS", 600_000, env),
    application_name: "migrate",
  };
}

/** Applies every pending migration on one connection; a database that is already current is left unchanged. */
export async function runMigrations(databaseUrl: string, options: MigrateOptions = {}): Promise<void> {
  const client = new pg.Client(migrationClientConfig(databaseUrl, options));
  await client.connect();
  try {
    const { rows } = await client.query<{ schema: string | null }>("select current_schema() as schema");
    const schema = rows[0]?.schema;
    if (!schema) {
      throw new Error("no schema of the connection's search_path exists; create it before migrating");
    }
    await migrate(drizzle(client), {
      migrationsFolder: options.migrationsFolder ?? MIGRATIONS_FOLDER,
      migrationsSchema: schema,
      migrationsTable: MIGRATIONS_TABLE,
    });
  } finally {
    await client.end();
  }
}

/** The error and its causes, outermost first (drizzle wraps pg's error as `cause`). */
function causeChain(err: unknown, max = 8): Array<Record<string, unknown>> {
  const chain: Array<Record<string, unknown>> = [];
  let current: unknown = err;
  while (typeof current === "object" && current !== null && chain.length < max && !chain.includes(current as Record<string, unknown>)) {
    chain.push(current as Record<string, unknown>);
    current = (current as { cause?: unknown }).cause;
  }
  return chain;
}

/** The first SQLSTATE along the cause chain. */
function sqlState(err: unknown): string | null {
  for (const link of causeChain(err)) {
    if (typeof link.code === "string" && /^[0-9A-Z]{5}$/.test(link.code)) return link.code;
  }
  return null;
}

export interface MigrationLocation {
  tag: string;
  /** 1-based position of the failing statement in the migration file. */
  statement: number;
  statements: number;
}

/**
 * Which migration and which statement failed, found by comparing the failing query of drizzle's error with the
 * statements of each journal entry (the migrator runs each statement of a file as one query). Null when the error
 * carries no query or the query is not a migration statement. Two identical statements in one file resolve to the
 * first of them.
 */
export function locateMigrationFailure(err: unknown, migrationsFolder: string = MIGRATIONS_FOLDER): MigrationLocation | null {
  const query = causeChain(err)
    .map((link) => link.query)
    .find((q): q is string => typeof q === "string");
  if (query === undefined) return null;
  try {
    const journal = JSON.parse(readFileSync(path.join(migrationsFolder, "meta", "_journal.json"), "utf8")) as {
      entries: Array<{ tag: string }>;
    };
    for (const { tag } of journal.entries) {
      const statements = readFileSync(path.join(migrationsFolder, `${tag}.sql`), "utf8").split("--> statement-breakpoint");
      const index = statements.findIndex((s) => s === query || s.trim() === query.trim());
      if (index !== -1) return { tag, statement: index + 1, statements: statements.length };
    }
  } catch {
    return null;
  }
  return null;
}

/** The lines printed for a failed migration: location and SQLSTATE, a timeout hint, the allow-listed error. */
export function migrationFailureReport(err: unknown, migrationsFolder: string = MIGRATIONS_FOLDER): string[] {
  const where = locateMigrationFailure(err, migrationsFolder);
  const state = sqlState(err);
  const head = [
    "migration failed",
    where ? `: ${where.tag}, statement ${where.statement} of ${where.statements}` : "",
    state ? `${where ? "," : ":"} SQLSTATE ${state}` : "",
  ].join("");
  const lines = [head];
  const hint = describeMigrationError(err);
  if (hint) lines.push(hint);
  lines.push(JSON.stringify(safeError(err)));
  return lines;
}

export interface MigrateCliConsole {
  log(line: string): void;
  error(line: string): void;
}

/** The deploy-time CLI (src/migrate.ts): 0 when the migrations apply, 1 with the safe report on stderr otherwise. */
export async function migrateCli(run: () => Promise<void>, out: MigrateCliConsole): Promise<number> {
  try {
    await run();
    out.log("migrations applied");
    return 0;
  } catch (err: unknown) {
    for (const line of migrationFailureReport(err)) out.error(line);
    return 1;
  }
}

/** One line for an operator, keyed on the SQLSTATE of a timeout (on the error or its cause); null for any other. */
export function describeMigrationError(err: unknown): string | null {
  const code = sqlState(err);
  if (code === "55P03") return "migration gave up waiting for a lock (lock_timeout): retry when the table is quiet";
  if (code === "57014") {
    return "migration exceeded statement_timeout: raise MIGRATION_STATEMENT_TIMEOUT_MS for this deploy if expected";
  }
  return null;
}
