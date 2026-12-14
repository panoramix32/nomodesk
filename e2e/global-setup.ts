// Runs once after the servers are up (Playwright starts them first; the API start script has already migrated and seeded
// the test database). It checks both servers answer, so a broken start fails here with a clear message, not in a test.
import type { FullConfig } from "@playwright/test";
import { API_URL, WEB_URL } from "./fixtures/env";

async function expectOk(url: string, label: string): Promise<void> {
  const response = await fetch(url).catch((error: unknown) => {
    throw new Error(`e2e: ${label} is not reachable at ${url}: ${String(error)}`);
  });
  if (!response.ok) throw new Error(`e2e: ${label} answered ${response.status} at ${url}`);
  const body = (await response.json()) as { status?: unknown };
  if (body.status !== "ok") throw new Error(`e2e: ${label} did not report status ok at ${url}`);
}

export default async function globalSetup(config: FullConfig): Promise<void> {
  await expectOk(`${WEB_URL}/healthz`, "the web server");
  // The API is only started when apps/api exists; the config tells us through its web server list.
  const apiStarted = (config.webServer ? [config.webServer].flat() : []).length > 1;
  if (apiStarted) await expectOk(`${API_URL}/health`, "the API");
}
