import os from "node:os";
import { defineConfig } from "vitest/config";

// Integration tests (*.int.test.ts) against this checkout's Postgres: TEST_DATABASE_URL is set by scripts/gate.mjs
// (or by `eval "$(node scripts/gate.mjs env)"` before a run by hand). One schema per vitest worker: test/setup/db.ts
// creates <FORGE_TEST_SCHEMA_PREFIX><VITEST_POOL_ID> (forge_w1 … forge_wN), migrates it and sets search_path, so test
// files run in parallel on one database without sharing rows. FORGE_TEST_WORKERS caps the workers (the gate sets it;
// default min(4, cpus-1)). Report contract: .forge-report/integration.json. Paths are package-relative (worktrees).
const workers = Number(process.env.FORGE_TEST_WORKERS) || Math.max(1, Math.min(4, os.cpus().length - 1));
// FORGE_AGENT=1 outside the gate: dot reporter, stop at the first failure (see vitest.config.ts); the gate drops it.
const agent = process.env.FORGE_AGENT === "1" && !process.env.FORGE_GATE_LEVEL;
const conditions = ["@nomodesk/source", "node", "development|production"];

export default defineConfig({
  resolve: { conditions },
  ssr: { resolve: { conditions } },
  test: {
    include: ["test/**/*.int.test.ts", "src/**/*.int.test.ts"],
    exclude: ["**/node_modules/**", "**/.claude/**", "**/dist/**"],
    setupFiles: ["test/setup/db.ts"],
    pool: "forks",
    maxWorkers: workers,
    fileParallelism: true,
    env: {
      NODE_ENV: "test",
      // The business clock of the acceptance criteria unless the caller pins another instant.
      FIXED_NOW: process.env.FIXED_NOW || "2026-12-14T09:00:00+02:00",
    },
    reporters: agent ? ["dot", "json"] : ["default", "json"],
    bail: agent ? 1 : 0,
    outputFile: { json: ".forge-report/integration.json" },
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
