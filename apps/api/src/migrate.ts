// Deploy-time migration entry point, built to dist/migrate.js. deploy/deploy.sh runs `node dist/migrate.js` in a
// one-off api container after the new images are pulled and before they serve traffic; `pnpm db:migrate` runs it in
// development. DATABASE_URL in dev and test (empty counts as unset); in production the PGHOST/PGPORT/PGUSER/PGPASSWORD/
// PGDATABASE parts from compose.prod.yml. Timeouts: MIGRATION_LOCK_TIMEOUT_MS (5000), MIGRATION_STATEMENT_TIMEOUT_MS
// (600000). Re-running it on a current database is a no-op and exits 0. A failure prints the migration tag, the
// statement number, the SQLSTATE and the allow-listed error, never the statement text or a value (db/migrate.ts
// migrateCli), and exits 1.
import { migrateCli, runMigrations } from "./db/migrate.js";

process.exitCode = await migrateCli(() => runMigrations(process.env.DATABASE_URL ?? ""), console);
