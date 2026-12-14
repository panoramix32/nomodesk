// Per-worker Postgres schema for the integration tests (setupFiles of vitest.integration.config.ts). Env contract, set
// by scripts/gate.mjs (by hand: `eval "$(node scripts/gate.mjs env)"`):
//   TEST_DATABASE_URL          the checkout's own test database (fallback postgres://app:app@127.0.0.1:55432/app_test)
//   FORGE_TEST_SCHEMA_PREFIX   schema name prefix, default "forge_w"
//   VITEST_POOL_ID             set by vitest per worker (1 … FORGE_TEST_WORKERS)
// Every worker gets its own schema on the shared database: created if missing and migrated (runMigrations is a no-op
// on a current schema), truncated before each file, never dropped mid-run. DATABASE_URL points the app under test and
// every helper query at that schema through `options=-c search_path=<schema>,public`; table names stay unqualified.
import { afterAll, beforeAll } from "vitest";
import { closeAdmin, ensureSchemaMigrated, testSchema, truncateAll, workerDatabaseUrl } from "./pg.js";

const schema = testSchema();
process.env.DATABASE_URL = workerDatabaseUrl(schema);
process.env.FORGE_TEST_SCHEMA = schema;

beforeAll(async () => {
  await ensureSchemaMigrated(schema);
  await truncateAll(schema);
});

afterAll(async () => {
  await closeAdmin();
});
