import { defineConfig } from "vitest/config";

// Unit tests: services and plugins with in-memory fakes, no database. Integration tests are *.int.test.ts
// (vitest.integration.config.ts). Tests-first files live under test/ac/, builder tests next to the source in src/.
// Report contract: .forge-report/unit.json.
// Paths are relative to this package (vitest's root), so the same config works in the main checkout and in a builder
// worktree under .claude/worktrees/<name>/apps/api; .claude/ is excluded so a run from the main tree never collects a
// worktree's copies.
// Workspace packages resolve to their TypeScript sources through the "@nomodesk/source" export condition, so tests
// never wait for a build of packages/shared.
// FORGE_AGENT=1 (an agent running its own package's tests): the dot reporter and a stop at the first failing test.
// Never inside the gate: scripts/gate.mjs sets FORGE_GATE_LEVEL and drops FORGE_AGENT. The json report is written in
// both modes.
const agent = process.env.FORGE_AGENT === "1" && !process.env.FORGE_GATE_LEVEL;
const conditions = ["@nomodesk/source", "node", "development|production"];

export default defineConfig({
  resolve: { conditions },
  ssr: { resolve: { conditions } },
  test: {
    include: ["test/**/*.test.ts", "src/**/*.test.ts"],
    exclude: ["**/*.int.test.ts", "**/node_modules/**", "**/.claude/**", "**/dist/**"],
    env: {
      NODE_ENV: "test",
      // The business clock of the acceptance criteria unless the caller pins another instant.
      FIXED_NOW: process.env.FIXED_NOW || "2026-12-14T09:00:00+02:00",
      // Unit tests never connect; an unroutable port makes any accidental query fail fast instead of hanging.
      DATABASE_URL: "postgres://app:app@127.0.0.1:1/unit_tests_never_connect",
    },
    reporters: agent ? ["dot", "json"] : ["default", "json"],
    bail: agent ? 1 : 0,
    outputFile: { json: ".forge-report/unit.json" },
    testTimeout: 15_000,
  },
});
