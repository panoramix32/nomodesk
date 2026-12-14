import { defineConfig } from "drizzle-kit";

// drizzle-kit generate | check. The whole v1 schema is one migration (ADR-4); later changes are follow-up migrations,
// never edits of a shipped one. The audit_log triggers and the DEFERRABLE unique on template_steps are hand-written
// at the end of 0000 (drizzle-kit has no syntax for either). Migrations are applied by src/migrate.ts (runMigrations),
// not by drizzle-kit, so no credentials are needed here.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema/index.ts",
  out: "./drizzle",
  strict: true,
  verbose: true,
});
