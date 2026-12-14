import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Component and unit tests of the web app. Tests-first files live under test/ac/, builder tests next to the source in
// src/. Report contract: .forge-report/unit.json. Paths are package-relative (builder worktrees); .claude/ is excluded
// so a run from the main tree never collects a worktree's copies.
// FORGE_AGENT=1 outside the gate: dot reporter and a stop at the first failure; the gate drops FORGE_AGENT.
const agent = process.env.FORGE_AGENT === "1" && !process.env.FORGE_GATE_LEVEL;
const conditions = ["@nomodesk/source", "node", "development|production"];

export default defineConfig({
  plugins: [react()],
  resolve: {
    conditions,
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  ssr: { resolve: { conditions } },
  test: {
    environment: "jsdom",
    include: ["test/**/*.test.{ts,tsx}", "src/**/*.test.{ts,tsx}"],
    exclude: ["**/node_modules/**", "**/.claude/**", "**/dist/**", "**/.next/**"],
    setupFiles: ["./test/setup/setup.ts"],
    env: { NODE_ENV: "test", NEXT_PUBLIC_API_URL: "http://api.test" },
    reporters: agent ? ["dot", "json"] : ["default", "json"],
    bail: agent ? 1 : 0,
    outputFile: { json: ".forge-report/unit.json" },
    testTimeout: 15_000,
  },
});
