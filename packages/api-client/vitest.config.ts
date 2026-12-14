import { defineConfig } from "vitest/config";

// Unit tests of the typed API client (fetch is injected; no network). Builder tests live next to the source in src/,
// tests-first files under test/ac/. Report contract: .forge-report/unit.json. Paths are package-relative (builder
// worktrees); .claude/ is excluded so a run from the main tree never collects a worktree's copies.
// @nomodesk/shared resolves to its TypeScript sources through the "@nomodesk/source" export condition (no build needed).
// FORGE_AGENT=1 outside the gate: dot reporter and a stop at the first failure; the gate drops FORGE_AGENT.
const agent = process.env.FORGE_AGENT === "1" && !process.env.FORGE_GATE_LEVEL;
const conditions = ["@nomodesk/source", "node", "development|production"];

export default defineConfig({
  resolve: { conditions },
  ssr: { resolve: { conditions } },
  test: {
    include: ["test/**/*.test.ts", "src/**/*.test.ts"],
    exclude: ["**/node_modules/**", "**/.claude/**", "**/dist/**"],
    env: { NODE_ENV: "test" },
    reporters: agent ? ["dot", "json"] : ["default", "json"],
    bail: agent ? 1 : 0,
    outputFile: { json: ".forge-report/unit.json" },
    testTimeout: 15_000,
  },
});
