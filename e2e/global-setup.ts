// Runs once after the servers are up. Playwright starts the web servers first, and the API start script
// (fixtures/start-api.mjs) migrates the test database and seeds it with `src/seed.ts --reset` before it serves. This
// setup then makes sure the run really starts on seeded data: it checks both servers answer, and that a seeded user can
// sign in with SEED_USER_PASSWORD. When that sign-in is refused (an API started some other way, a database that was
// emptied in between) it runs the seed command against the test database itself and checks again, so a missing seed
// fails here with a clear message and not in a test. Works with the local database and on CI: it only needs
// TEST_DATABASE_URL (the compose.test.yml database by default) and SEED_USER_PASSWORD (a fixed fake one by default).
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FullConfig } from "@playwright/test";
import { API_URL, AUTH_SECRET, FIXED_NOW, resolveUser, SEED_PASSWORD, TEST_DATABASE_URL, WEB_URL } from "./fixtures/env";

const apiDir = join(dirname(fileURLToPath(import.meta.url)), "..", "apps", "api");

async function expectOk(url: string, label: string): Promise<void> {
  const response = await fetch(url).catch((error: unknown) => {
    throw new Error(`e2e: ${label} is not reachable at ${url}: ${String(error)}`);
  });
  if (!response.ok) throw new Error(`e2e: ${label} answered ${response.status} at ${url}`);
  const body = (await response.json()) as { status?: unknown };
  if (body.status !== "ok") throw new Error(`e2e: ${label} did not report status ok at ${url}`);
}

/** True when the administrator of the seed can sign in with the seed password (the Origin header is required, SPEC §6). */
async function seedUserCanSignIn(): Promise<boolean> {
  const response = await fetch(`${API_URL}/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: WEB_URL },
    body: JSON.stringify({ email: resolveUser("admin").email, password: SEED_PASSWORD }),
  }).catch(() => null);
  return response?.ok === true;
}

/** Runs the seed command against the test database: the same command the API start script runs. */
function runSeedCommand(): void {
  const result = spawnSync(
    process.execPath,
    ["--conditions=@nomodesk/source", "--import", "tsx", "src/seed.ts", "--reset"],
    {
      cwd: apiDir,
      stdio: "inherit",
      env: {
        ...process.env,
        NODE_ENV: "development",
        DATABASE_URL: TEST_DATABASE_URL,
        AUTH_SECRET,
        SEED_USER_PASSWORD: SEED_PASSWORD,
        DEMO_MODE: "true",
        FIXED_NOW,
      },
    },
  );
  if (result.status !== 0) throw new Error(`e2e: the seed command failed with status ${String(result.status)}`);
}

export default async function globalSetup(config: FullConfig): Promise<void> {
  await expectOk(`${WEB_URL}/healthz`, "the web server");
  // The API is only started when apps/api exists; the config tells us through its web server list.
  const apiStarted = (config.webServer ? [config.webServer].flat() : []).length > 1;
  if (!apiStarted) return;
  await expectOk(`${API_URL}/health`, "the API");

  if (await seedUserCanSignIn()) return;
  if (!existsSync(join(apiDir, "src", "seed.ts"))) {
    throw new Error("e2e: the test database holds no seed and apps/api/src/seed.ts does not exist");
  }
  runSeedCommand();
  if (!(await seedUserCanSignIn())) {
    throw new Error(
      `e2e: ${resolveUser("admin").email} cannot sign in with SEED_USER_PASSWORD after seeding the test database`,
    );
  }
}
