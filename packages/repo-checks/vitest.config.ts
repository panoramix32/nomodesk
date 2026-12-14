import { defineConfig } from "vitest/config";

// Repository-level static checks: they read files anywhere in the checkout (README, package.json scripts, web sources,
// compose files), found from this package by walking up to pnpm-workspace.yaml, so a worktree checks its own copy.
// Tests-first files live under test/, builder tests next to the helpers in src/. Report contract:
// .forge-report/unit.json. turbo never caches this package's test:unit (packages/repo-checks/turbo.json): its inputs
// are the whole repository. .claude/ is excluded so a run from the main tree never collects a worktree's copies.
// FORGE_AGENT=1 outside the gate: dot reporter and a stop at the first failure; the gate drops FORGE_AGENT.
const agent = process.env.FORGE_AGENT === "1" && !process.env.FORGE_GATE_LEVEL;

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts", "src/**/*.test.ts"],
    exclude: ["**/node_modules/**", "**/.claude/**", "**/dist/**"],
    reporters: agent ? ["dot", "json"] : ["default", "json"],
    bail: agent ? 1 : 0,
    outputFile: { json: ".forge-report/unit.json" },
    testTimeout: 15_000,
  },
});
