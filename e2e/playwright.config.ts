// Playwright harness (stack-web-docker): the BUILT standalone web server and the API on the test database, the business clock
// pinned, Chromium for everything and WebKit for the @smoke tests. Never `next dev` or `next start`.
//
// Environment (all optional):
//   TEST_DATABASE_URL                       test database (default: the compose.test.yml database on 127.0.0.1:55432)
//   NEXT_PUBLIC_API_URL                     must equal the value the web build was compiled with (default http://localhost:8080)
//   E2E_WEB_PORT                            web port (default 3000)
//   E2E_PROJECTS                            comma list of projects to define (default "chromium,webkit-smoke")
//   PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH     use this Chromium binary instead of Playwright's own download
//   FORGE_VISUAL=1                          also run the @visual tests (Linux CI only; baselines are Linux-only)
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, devices, type PlaywrightTestConfig } from "@playwright/test";
import {
  API_PORT,
  API_URL,
  AUTH_SECRET,
  FIXED_NOW,
  SEED_PASSWORD,
  TEST_DATABASE_URL,
  WEB_PORT,
  WEB_URL,
} from "./fixtures/env";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const ci = Boolean(process.env.CI);
const chromiumPath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
const wanted = (process.env.E2E_PROJECTS ?? "chromium,webkit-smoke").split(",").map((name) => name.trim());

const chromium = {
  name: "chromium",
  use: {
    ...devices["Desktop Chrome"],
    ...(chromiumPath ? { launchOptions: { executablePath: chromiumPath } } : {}),
  },
};
const webkitSmoke = { name: "webkit-smoke", grep: /@smoke/, use: { ...devices["Desktop Safari"] } };

// The API is started only once it exists (T-5); until then the web-only specs still run.
const apiExists = existsSync(join(root, "apps", "api", "src", "server.ts"));

const webServers: NonNullable<PlaywrightTestConfig["webServer"]> = [];
if (apiExists) {
  webServers.push({
    command: `node ${join(here, "fixtures", "start-api.mjs")}`,
    url: `${API_URL}/health`,
    timeout: 120_000,
    reuseExistingServer: false,
    stdout: "pipe",
    stderr: "pipe",
    env: {
      NODE_ENV: "development",
      HOST: "localhost",
      PORT: String(API_PORT),
      LOG_LEVEL: "warn",
      DATABASE_URL: TEST_DATABASE_URL,
      AUTH_SECRET,
      PUBLIC_WEB_URL: WEB_URL,
      PUBLIC_API_URL: API_URL,
      CORS_ORIGINS: WEB_URL,
      SMTP_URL: "",
      STORAGE_DRIVER: "fs",
      STORAGE_FS_DIR: ".data/e2e-attachments",
      DEMO_MODE: "true",
      SEED_USER_PASSWORD: SEED_PASSWORD,
      FIXED_NOW,
    },
  });
}
webServers.push({
  command: `node ${join(here, "fixtures", "start-web.mjs")}`,
  url: `${WEB_URL}/healthz`,
  timeout: 120_000,
  reuseExistingServer: false,
  stdout: "pipe",
  stderr: "pipe",
  env: {
    NODE_ENV: "production",
    PORT: String(WEB_PORT),
    HOSTNAME: "localhost",
    APP_VERSION: "e2e",
    API_INTERNAL_URL: API_URL,
  },
});

export default defineConfig({
  testDir: ".",
  testMatch: "**/*.{spec,test}.ts",
  testIgnore: ["**/node_modules/**", "**/test-results/**", "**/playwright-report/**"],
  grepInvert: process.env.FORGE_VISUAL ? undefined : /@visual/,
  snapshotPathTemplate: "{testDir}/regression/__baselines__/{testFilePath}/{arg}{ext}",
  fullyParallel: false,
  workers: 1,
  forbidOnly: true,
  retries: ci ? 1 : 0,
  timeout: 30_000,
  expect: { timeout: 7_500 },
  reporter: [["line"], ["json", { outputFile: ".forge-report/e2e.json" }]],
  globalSetup: "./global-setup.ts",
  use: {
    baseURL: WEB_URL,
    locale: "el-GR",
    timezoneId: "Europe/Athens",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [chromium, webkitSmoke].filter((project) => wanted.includes(project.name)),
  webServer: webServers,
});
