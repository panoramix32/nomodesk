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
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";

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

/** One line for an operator, keyed on the SQLSTATE of a timeout; null for any other error. */
export function describeMigrationError(err: unknown): string | null {
  const code = (err as { code?: unknown } | null)?.code;
  if (code === "55P03") return "migration gave up waiting for a lock (lock_timeout): retry when the table is quiet";
  if (code === "57014") {
    return "migration exceeded statement_timeout: raise MIGRATION_STATEMENT_TIMEOUT_MS for this deploy if expected";
  }
  return null;
}
