import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

// The monorepo root: standalone output traces workspace packages from here (docker/Dockerfile.web copies
// apps/web/.next/standalone and runs apps/web/server.js).
const monorepoRoot = fileURLToPath(new URL("../..", import.meta.url));

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: monorepoRoot,
  poweredByHeader: false,
  reactStrictMode: true,
  // Next would write AGENTS.md files into the repository on `next dev`; the project keeps its own agent rules.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // Workspace packages are plain ESM; the bundler compiles them with the app.
  transpilePackages: ["@nomodesk/shared", "@nomodesk/api-client", "@nomodesk/ui-tokens"],
};

export default createNextIntlPlugin("./src/i18n/request.ts")(nextConfig);
