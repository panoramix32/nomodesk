// Runs once after the servers are up. Playwright starts the web servers first, and the API start script
// (fixtures/start-api.mjs) migrates the test database and seeds it with `src/seed.ts --reset` before it serves. This
// setup then makes sure the run really starts on seeded data: it checks both servers answer, and that a seeded user can
// sign in with SEED_USER_PASSWORD. Only when the API answers that sign-in with a real "invalid credentials" (401
// auth.invalid-email-or-password) does it run the seed command itself and check again; an unreachable API, a 429, an
// Origin refusal or any other answer fails the setup with a clear message instead. The reset deletes data, so it also
// refuses unless the database named by TEST_DATABASE_URL ends in "_test" (the compose.test.yml database is app_test).
// Needs TEST_DATABASE_URL (that database by default) and SEED_USER_PASSWORD (a fixed fake one by default).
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

type SignIn = "ok" | "invalid-credentials";

/** Signs the seed administrator in (the Origin header is required, SPEC §6); anything but success or a refused password throws. */
async function signInSeedAdmin(): Promise<SignIn> {
  const email = resolveUser("admin").email;
  const response = await fetch(`${API_URL}/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: WEB_URL },
    body: JSON.stringify({ email, password: SEED_PASSWORD }),
  }).catch((error: unknown) => {
    throw new Error(`e2e: the API is not reachable at ${API_URL} for the seed sign-in: ${String(error)}`);
  });
  if (response.ok) return "ok";
  const body = (await response.json().catch(() => ({}))) as { code?: unknown };
  if (response.status === 401 && body.code === "auth.invalid-email-or-password") return "invalid-credentials";
  throw new Error(
    `e2e: the seed sign-in of ${email} was answered ${response.status}${typeof body.code === "string" ? ` (${body.code})` : ""}, not a refused password; the database is not reset for that`,
  );
}

/** The seed command resets the database: only a database whose name ends in "_test" may be reset. */
function assertTestDatabase(): void {
  const name = decodeURIComponent(new URL(TEST_DATABASE_URL).pathname.replace(/^\//, ""));
  if (!name.endsWith("_test")) {
    throw new Error(`e2e: refusing to reset the database "${name}": TEST_DATABASE_URL must name a database ending in _test`);
  }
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

  if ((await signInSeedAdmin()) === "ok") return;
  if (!existsSync(join(apiDir, "src", "seed.ts"))) {
    throw new Error("e2e: the test database holds no seed and apps/api/src/seed.ts does not exist");
  }
  assertTestDatabase();
  runSeedCommand();
  if ((await signInSeedAdmin()) !== "ok") {
    throw new Error(
      `e2e: ${resolveUser("admin").email} cannot sign in with SEED_USER_PASSWORD after seeding the test database`,
    );
  }
}
