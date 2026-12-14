// Lighthouse budget of the sign-in page (SPEC §12.3): performance, accessibility and best practices at least 90 each,
// desktop preset, median of LIGHTHOUSE_RUNS audits (default 3), each in a fresh tab after a warm-up request.
//
// Two ways in:
//   - `runLighthouse(url, { port })`: audits `url` in a Chromium that already listens on the remote debugging `port`
//     (the e2e acceptance test launches that browser itself).
//   - `node e2e/lighthouse.mjs` (the gate's `lighthouse` step): starts the built standalone web server and a Chromium,
//     audits /signin and writes `.forge-report/lighthouse.json` (Playwright JSON shape, one test per page).
//     The sign-in page needs no API, so none is started. Browser: CHROME_PATH, else
//     PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, else Playwright's own Chromium.
//
// Environment: LIGHTHOUSE_RUNS, LIGHTHOUSE_MIN_SCORE (default 90), LIGHTHOUSE_AC_TITLE (title of the report entry),
// LIGHTHOUSE_WEB_PORT (default: a free port).
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import lighthouse, { desktopConfig } from "lighthouse";

const here = dirname(fileURLToPath(import.meta.url));
const CATEGORIES = ["performance", "accessibility", "best-practices"];
const PAGES = ["/signin"];

/** Median of a non-empty list of numbers. */
export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Category scores of one Lighthouse result, 0 to 100 (a category that could not be scored counts as 0). */
export function scoresOf(lhr) {
  const score = (id) => Math.round((lhr.categories[id]?.score ?? 0) * 100);
  return {
    performance: score("performance"),
    accessibility: score("accessibility"),
    bestPractices: score("best-practices"),
  };
}

/** Median scores per category over a list of runs. */
export function medianScores(runs) {
  return {
    performance: median(runs.map((run) => run.performance)),
    accessibility: median(runs.map((run) => run.accessibility)),
    bestPractices: median(runs.map((run) => run.bestPractices)),
  };
}

/**
 * Audits `url` LIGHTHOUSE_RUNS times through the browser listening on `port` and returns the median of each category.
 * @param {string} url
 * @param {{ port: number, runs?: number }} options
 * @returns {Promise<{ performance: number, accessibility: number, bestPractices: number }>}
 */
export async function runLighthouse(url, { port, runs = Number(process.env.LIGHTHOUSE_RUNS || 3) }) {
  // Warm-up: the first request of a fresh server pays for compiling and caching; it must not count.
  await fetch(url).catch(() => undefined);
  const results = [];
  for (let run = 0; run < Math.max(1, runs); run += 1) {
    const result = await lighthouse(
      url,
      { port, output: "json", logLevel: "error", onlyCategories: CATEGORIES },
      desktopConfig,
    );
    if (!result) throw new Error(`lighthouse returned no result for ${url}`);
    results.push(scoresOf(result.lhr));
  }
  return medianScores(results);
}

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() => resolve(typeof address === "object" && address ? address.port : 0));
    });
  });
}

async function waitFor(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`${url} did not answer within ${timeoutMs} ms`);
}

/** One report entry in the Playwright JSON shape the gate and ac-trace read. */
function reportEntry(title, page, scores, min, error) {
  const failures = error
    ? [String(error?.stack ?? error)]
    : Object.entries(scores)
        .filter(([, value]) => value < min)
        .map(([category, value]) => `${page}: ${category} ${value} is below ${min}`);
  const passed = failures.length === 0;
  return {
    title,
    file: "lighthouse.mjs",
    tests: [
      {
        status: passed ? "expected" : "unexpected",
        expectedStatus: "passed",
        results: [{ status: passed ? "passed" : "failed", errors: failures.map((message) => ({ message })) }],
      },
    ],
  };
}

async function main() {
  const min = Number(process.env.LIGHTHOUSE_MIN_SCORE || 90);
  const webPort = Number(process.env.LIGHTHOUSE_WEB_PORT || (await freePort()));
  const webUrl = `http://localhost:${webPort}`;
  const server = spawn(process.execPath, [join(here, "fixtures", "start-web.mjs")], {
    env: {
      ...process.env,
      NODE_ENV: "production",
      PORT: String(webPort),
      HOSTNAME: "localhost",
      APP_VERSION: "lighthouse",
    },
    stdio: ["ignore", "inherit", "inherit"],
  });
  const specs = [];
  let browser;
  try {
    await waitFor(`${webUrl}/healthz`, 120_000);
    const { chromium } = await import("@playwright/test");
    const executablePath = process.env.CHROME_PATH || process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
    const debugPort = await freePort();
    browser = await chromium.launch({
      ...(executablePath ? { executablePath } : {}),
      args: [`--remote-debugging-port=${debugPort}`],
    });
    for (const page of PAGES) {
      const title =
        process.env.LIGHTHOUSE_AC_TITLE ||
        `${page} scores at least ${min} for performance, accessibility and best practices (desktop, median)`;
      try {
        const scores = await runLighthouse(`${webUrl}${page}`, { port: debugPort });
        console.log(`lighthouse ${page}: ${JSON.stringify(scores)}`);
        specs.push(reportEntry(title, page, scores, min));
      } catch (error) {
        specs.push(reportEntry(title, page, {}, min, error));
      }
    }
  } finally {
    await browser?.close().catch(() => undefined);
    server.kill("SIGTERM");
  }
  const report = { suites: [{ title: "lighthouse", file: "lighthouse.mjs", specs, suites: [] }], errors: [] };
  mkdirSync(join(here, ".forge-report"), { recursive: true });
  writeFileSync(join(here, ".forge-report", "lighthouse.json"), `${JSON.stringify(report, null, 2)}\n`);
  const failed = specs.filter((spec) => spec.tests[0].status !== "expected");
  for (const spec of failed) console.error(spec.tests[0].results[0].errors.map((e) => e.message).join("\n"));
  return failed.length === 0 ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.error(error);
      process.exit(1);
    },
  );
}
