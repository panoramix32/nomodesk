// Schema plumbing for test/setup/db.ts and for tests that need direct SQL: the worker's schema name and URL, migrate,
// truncate. Truncation skips drizzle's journal (__drizzle_migrations), which lives in each worker schema.
import pg from "pg";
import { MIGRATIONS_TABLE, runMigrations } from "../../src/db/migrate.js";

export const DEFAULT_TEST_DATABASE_URL = "postgres://app:app@127.0.0.1:55432/app_test";

export function testDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  return url && url.trim() !== "" ? url : DEFAULT_TEST_DATABASE_URL;
}

/** `<FORGE_TEST_SCHEMA_PREFIX><VITEST_POOL_ID>`, e.g. forge_w1. */
export function testSchema(env: NodeJS.ProcessEnv = process.env): string {
  const schema = `${env.FORGE_TEST_SCHEMA_PREFIX || "forge_w"}${env.VITEST_POOL_ID || "1"}`;
  if (!/^[a-z_][a-z0-9_]*$/.test(schema)) throw new Error(`invalid test schema name "${schema}"`);
  return schema;
}

/** The test database URL with the worker schema first on the search_path. */
export function workerDatabaseUrl(schema: string, base: string = testDatabaseUrl()): string {
  const url = new URL(base);
  url.searchParams.set("options", `-c search_path=${schema},public`);
  return url.toString();
}

let admin: pg.Pool | null = null;

/** A small pool on the worker schema, shared by the helpers of one test file. */
export function adminPool(): pg.Pool {
  admin ??= new pg.Pool({ connectionString: workerDatabaseUrl(testSchema()), max: 2 });
  return admin;
}

export async function closeAdmin(): Promise<void> {
  const pool = admin;
  admin = null;
  await pool?.end();
}

export async function ensureSchemaMigrated(schema: string): Promise<void> {
  const client = new pg.Client({ connectionString: testDatabaseUrl() });
  await client.connect();
  try {
    await client.query(`create schema if not exists "${schema}"`);
  } finally {
    await client.end();
  }
  await runMigrations(workerDatabaseUrl(schema));
}

/** The tables of the schema that hold test data: everything but the migration journal. */
export async function dataTables(schema: string, db: pg.Pool = adminPool()): Promise<string[]> {
  const { rows } = await db.query<{ name: string }>(
    "select tablename as name from pg_tables where schemaname = $1 and tablename <> $2 order by tablename",
    [schema, MIGRATIONS_TABLE],
  );
  return rows.map((r) => r.name);
}

/** Empties every data table of this worker's schema (never another worker's, never the journal). */
export async function truncateAll(schema: string = testSchema(), db: pg.Pool = adminPool()): Promise<void> {
  const tables = await dataTables(schema, db);
  if (tables.length === 0) return;
  const list = tables.map((t) => `"${schema}"."${t}"`).join(", ");
  await db.query(`truncate table ${list} restart identity cascade`);
}
