import { defineConfig } from "vitest/config";

// Unit tests of the shared contract and domain functions. Tests-first files live under test/ac/, builder tests next to
// the source in src/. Report contract: .forge-report/unit.json. Paths are package-relative (builder worktrees);
// .claude/ is excluded so a run from the main tree never collects a worktree's copies.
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
