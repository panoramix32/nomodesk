#!/usr/bin/env node
// Forge quality gate. Runs the steps in forge.gate.json, stores full logs on disk and prints ONLY a
// compact summary + the error lines of failing steps, so agents spend tokens on fixes, not log noise.
//
// Usage: node scripts/gate.mjs <quick|full|release> [--ci] [--only id1,id2] [--files a,b] [--red-proof [--all]]
//                              [--hypothesis "<text>"]
//        node scripts/gate.mjs env
//   Flags may appear anywhere. Exit 0 = pass, 1 = fail, 2 = usage/config error (no last.json written).
//   --only is a partial run: recorded in .forge/gate/last-partial.json + history, never in last.json.
//   --files a,b (with --only): a targeted run — steps that declare `filesCmd` run only the listed test files
//     (grouped per package, `{pkg}` and `{files}` expanded; `filesMatch` picks the files of each step); the summary
//     records `files` and each step's `files`. The tests-first red proof accepts such a run when every tests-first
//     file is in it; checkpoints never do.
//   --red-proof tags the run (`redProof: true`): the tests-first set is expected to end red. "wave tests" prefers it;
//     the retro reports those runs apart from real failures. Without --files it targets the tests-first files by
//     itself (2.4.0): the test files changed since "wave start" of the open wave, in the steps whose `filesMatch`
//     selects them. --all runs the whole suite instead (the pre-2.4.0 behaviour).
//   Every step gets FORGE_TEST_NAME, FORGE_TEST_DB_PORT and TEST_DATABASE_URL (this checkout's own test stack),
//   FORGE_TEST_WORKERS / FORGE_TEST_SCHEMA_PREFIX (one Postgres schema per vitest worker, see stack-api) and, inside a
//   linked worktree, TURBO_CACHE_DIR pointing at the main checkout's cache; "env" prints them as export lines.
//   On Windows the derived FORGE_TEST_DB_PORT steps past the Hyper-V excluded port ranges (2.5.0).
//   Streak guard (2.5.0, local runs only; keyed on the failure since 2.6.0): the 3rd consecutive failure of one level
//     with the same failKey (the failing required step ids plus each one's first failing test title or suite error,
//     from its reports) prints ESCALATE; a 4th run of that level is refused (exit 2), whatever the tree, unless it
//     states what it tests with --hypothesis "<text>" (recorded in the history entry). A pass of the level or a
//     different failure ends the streak. Red-proof and --only runs never count; --ci is exempt; optional and advisory
//     steps are never in the key. Keyed on the working tree (2.5.0), every edit reset it: taxnews (2.3.0) paid seven
//     full runs, about 10 million tokens, for one Lighthouse budget whose cause was the laptop on battery and an
//     emulated browser. Forge's rule for fixes is the same: the third failed attempt escalates, no fourth blind patch.
//   Re-run hint (2.6.0, GAT-1): a failed complete full/release run prints the command that re-runs only its failed
//     required steps (`--only a,b`), the `--files` form when the reports name every failing test file, and Playwright's
//     own `--last-failed` when a Playwright report failed; then one complete run, the only one a checkpoint reads.
//     Projects ran the gate 36, 51 and 66 times; most of those were complete runs to verify a one-step fix.
//   Affected-only quick (2.6.0, GAT-5): at level quick, with a build wave open ("tests"/"building") whose start commit
//     exists, the steps marked `turboAffected` run with `--affected` and TURBO_SCM_BASE=<wave start> (turbo's default
//     base, main, is wrong in a worktree); recorded as `affected: {base, wave, steps}` in the summary and `affected: true`
//     per step. A step that selects no package re-runs whole (`affectedFallback`). Never with --ci, --red-proof or
//     --files, never at full or release: quick is never checkpoint evidence (forge-state reads full/release only).
//   FORGE_AGENT (2.6.0, GAT-6) is removed from every step's environment: it is an agent's opt-in to a compact reporter
//     that stops at the first failure (scaffold vitest/jest/Playwright configs); gate runs keep every test and message.
//   Environment block (2.5.0): a failed run whose failing step is e2e, lighthouse or visual prints platform/arch,
//     power state and CPU performance (Windows), load average (Linux/macOS), CHROME_PATH and, on Windows ARM64, the
//     machine type of the browser that ran. On Windows ARM64 with CHROME_PATH unset the gate points CHROME_PATH at an
//     installed ARM64-native Chrome/Edge (Playwright's chromium is an x64 build that runs emulated there).
//
// Step fields (forge.gate.json "steps"):
//   id, level (quick|full|release), cmd (run with bash -c from the project root),
//   required (default true), timeoutSec (default 600), when (path or [paths] that must exist; a missing path means
//   the step does not apply to this project: it is recorded as not applicable (`na: true`, "n/a" in the summary),
//   never as a skipped step),
//   platform (web|mobile|api: if the project targets it and `when` is missing the step FAILS),
//   requires ([commands] that must be on PATH, else skipped / failed when required),
//   reports (unit|integration|e2e|mobile|lighthouse: runner reports in **/.forge-report/<kind>.{json,xml}),
//   minTests (default 1 when reports is set), parallel (adjacent parallel steps run concurrently),
//   failIfLogMatches (regex; a match fails the step, e.g. turbo "No tasks were executed"),
//   maxSkipped (count) / maxSkippedPct (0-100): skip budget — more skipped tests than allowed fails the step
//   (no limit when neither is set; skipped counts are always in the summary line and last.json),
//   expectSkipped (regex on test title or file: env-gated tests that another step runs for real, e.g. "@real";
//   matching skips are "declared" and don't count against the budget),
//   requiresAny ([commands] of which at least one must be on PATH, e.g. gitleaks or docker),
//   filesCmd (command template for --files runs: {pkg} = package dir, {files} = quoted paths relative to it),
//   filesMatch (regex on the listed paths that selects this step's files; none matching ⇒ the step is skipped),
//   retries (default 0) + retryOn (regex on the log: re-run the step after a backoff when it fails on a transient
//   error such as a registry timeout; a pass on retry is recorded as `flaky: true` with `attempts`),
//   retryBackoffSec (default 5; doubled per attempt),
//   advisory (2.6.0, boolean): the step runs and is reported (`advisory: true`, `advisoryResult` pass|fail|skipped|n/a,
//   `advisory-fail` in the summary line, one `advisory:` line per failure) but is never required: its failure does not
//   fail the gate, never enters the streak key or the re-run hint, and forge-state's skipped-required-step check passes
//   it over (`required: false`). For checks not yet proven on a real project; `required: true` with it is a config error.
//   turboAffected (2.6.0, boolean, needs a `turbo run` cmd): the step may run affected-only at quick (see above).
// Top-level: failFast (default false), tailLines (default 40), concurrency (default 2).
//
// Standalone: Node >= 22 built-ins only. Copied into projects by Forge; do not import plugin code.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

export const LEVELS = ["quick", "full", "release"];
/** A path with one of these would end or expand the double-quoted shell string a files command is built from. */
export const UNSAFE_PATH = /["$`\\\r\n]|[\x00-\x1f]/;
export const USAGE = "usage: node scripts/gate.mjs <quick|full|release> [--ci] [--only id1,id2] [--files a,b] [--red-proof [--all]] [--hypothesis \"<text>\"] | node scripts/gate.mjs env";
const PLATFORMS = ["web", "mobile", "api"];

// >>> forge-report-parser (identical copy in gate.mjs and ac-trace.mjs — keep in sync)
export const REPORT_SKIP_DIRS = new Set(["node_modules", ".git", ".next", "dist", ".turbo", ".forge", ".claude", ".expo"]);

/** All runner reports under root: **\/.forge-report/<kind>.{json,xml} (kind null = every report). */
export function findReportFiles(root, kind = null) {
  const out = [];
  const walk = (dir) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (!e.isDirectory() || REPORT_SKIP_DIRS.has(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.name !== ".forge-report") { walk(p); continue; }
      let files = [];
      try { files = fs.readdirSync(p, { withFileTypes: true }); } catch { continue; }
      for (const f of files) {
        const m = /^(.+)\.(json|xml)$/i.exec(f.name);
        if (f.isFile() && m && (!kind || m[1] === kind)) out.push(path.join(p, f.name));
      }
    }
  };
  walk(root);
  return out.sort();
}

const decodeXml = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|quot|apos|amp);/gi, (_, e) => {
  const k = e.toLowerCase();
  if (k[0] === "#") return String.fromCodePoint(k[1] === "x" ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10));
  return { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" }[k];
});
const xmlAttrs = (s) => {
  const a = {};
  for (const m of s.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) a[m[1]] = decodeXml(m[2] ?? m[3] ?? "");
  return a;
};

function parseJUnit(text) {
  const tests = [];
  // CDATA becomes escaped text (a <testcase> inside it never matches a tag) so failure text survives; comments go.
  const clean = text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, c) => c.replace(/&/g, "&amp;").replace(/</g, "&lt;")).replace(/<!--[\s\S]*?-->/g, "");
  const suites = [];
  let cur = null;
  const re = /<(\/?)(testsuite|testcase|failure|error|skipped)\b((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;
  for (const m of clean.matchAll(re)) {
    const [, close, tag, rawAttrs, selfClose] = m;
    if (tag === "testsuite") {
      if (close) suites.pop();
      else if (!selfClose) suites.push(xmlAttrs(rawAttrs).name || "");
    } else if (tag === "testcase") {
      if (close) { if (cur) tests.push(cur); cur = null; continue; }
      const a = xmlAttrs(rawAttrs);
      const parts = [...suites];
      if (a.classname && a.classname !== a.name) parts.push(a.classname);
      parts.push(a.name || "");
      const t = { title: parts.filter(Boolean).join(" "), status: "passed" };
      if (selfClose) tests.push(t); else cur = t;
    } else if (cur && !close) {
      if (tag === "skipped") { if (cur.status !== "failed") cur.status = "skipped"; continue; }
      cur.status = "failed";
      const a = xmlAttrs(rawAttrs);
      const text = selfClose ? "" : decodeXml(clean.slice(m.index + m[0].length).split("<")[0]).trim();
      const message = [a.type, a.message, text].filter(Boolean).join(": ");
      if (message && !cur.message) cur.message = message;
    }
  }
  if (cur) tests.push(cur);
  return { format: "junit", tests, errors: [] };
}

const JEST_STATUS = { passed: "passed", focused: "passed", failed: "failed", skipped: "skipped", pending: "skipped", disabled: "skipped", todo: "todo" };

function parseJestLike(j) {
  const tests = [];
  const errors = [];
  for (const tr of j.testResults) {
    const file = String(tr.name || tr.testFilePath || "").replace(/\\/g, "/");
    let failed = 0;
    for (const a of tr.assertionResults || tr.testResults || []) {
      const title = a.fullName || [...(a.ancestorTitles || []), a.title].filter(Boolean).join(" ");
      const status = JEST_STATUS[a.status] || "skipped";
      const t = { title, status, file };
      if (status === "failed") {
        failed++;
        const msgs = Array.isArray(a.failureMessages) ? a.failureMessages.filter(Boolean).map(String) : [];
        const message = msgs.length ? msgs.join("\n") : String(a.failureMessage || "");
        if (message) t.message = message;
      }
      tests.push(t);
    }
    if (tr.status === "failed" && failed === 0) {
      errors.push(`${file || "test file"}: ${String(tr.message || tr.failureMessage || "suite failed").split("\n").find((l) => l.trim()) || "suite failed"}`);
    }
  }
  if (j.success === false && errors.length === 0 && !tests.some((t) => t.status === "failed")) {
    errors.push("runner reported success:false with no failed test (unhandled error?)");
  }
  return { format: "jest", tests, errors };
}

const PW_RESULT = { passed: "passed", failed: "failed", timedOut: "failed", interrupted: "failed", skipped: "skipped" };

function parsePlaywright(j) {
  const tests = [];
  const errors = (j.errors || []).map((e) => `playwright: ${String(e.message || e.value || e).split("\n")[0]}`);
  const walk = (suite, parents) => {
    const titles = suite.title ? [...parents, suite.title] : parents;
    for (const spec of suite.specs || []) {
      for (const t of spec.tests || []) {
        const results = t.results || [];
        const last = results[results.length - 1];
        let status;
        if (t.status === "skipped" || t.expectedStatus === "skipped") status = "skipped";
        else if (t.status === "unexpected") status = "failed";
        else if (t.expectedStatus === "failed") status = "skipped"; // test.fail(): known-broken, never counts as passed
        else if (t.status === "expected" || t.status === "flaky") status = last?.status === "skipped" ? "skipped" : "passed";
        else status = PW_RESULT[last?.status] || "skipped";
        const entry = { title: [...titles, spec.title].filter(Boolean).join(" "), status, file: String(spec.file || suite.file || "").replace(/\\/g, "/") };
        if (status === "failed") {
          const errs = (Array.isArray(last?.errors) && last.errors.length ? last.errors : last?.error ? [last.error] : []).map((e) => String(e?.message || e?.value || e || "")).filter(Boolean);
          if (errs.length) entry.message = errs.join("\n");
        }
        tests.push(entry);
      }
    }
    for (const s of suite.suites || []) walk(s, titles);
  };
  for (const s of j.suites) walk(s, []);
  return { format: "playwright", tests, errors };
}

/** Parse one report's text → { format, tests: [{title, status: passed|failed|skipped|todo, message?}], errors: [] }. Throws if unrecognised. Failed tests carry the runner's failure message when it has one. */
export function parseReportText(text) {
  const t = text.replace(/^\uFEFF/, "").trim();
  if (t.startsWith("<")) return parseJUnit(t);
  const j = JSON.parse(t);
  if (j && Array.isArray(j.testResults)) return parseJestLike(j);
  if (j && Array.isArray(j.suites)) return parsePlaywright(j);
  throw new Error("unrecognised report format (expected vitest/jest JSON, Playwright JSON or JUnit XML)");
}

export function parseReportFile(file) {
  return parseReportText(fs.readFileSync(file, "utf8"));
}

/** Counts for a parsed report list. Suite-level errors count as failures. */
export function summarizeTests(parsed) {
  const c = { passed: 0, failed: 0, skipped: 0, todo: 0, total: 0 };
  for (const p of parsed) {
    for (const t of p.tests) c[t.status] = (c[t.status] || 0) + 1;
    c.failed += p.errors.length;
  }
  c.total = c.passed + c.failed + c.skipped + c.todo;
  return c;
}
// <<< forge-report-parser

// ---------- skip budget ----------
export const SKIP_SAMPLE = 5;

/**
 * Skip budget of one step (maxSkipped / maxSkippedPct, expectSkipped) against its parsed reports.
 * Returns { skipped, declared, counted, pct, limit, limitLabel, over, sample }:
 *   skipped  = every skipped test in the reports; declared = those matching expectSkipped (title or file);
 *   counted  = skipped − declared, the number the budget applies to; pct = counted as % of all tests (1 decimal);
 *   limit    = the allowed count (the stricter of maxSkipped and floor(total × maxSkippedPct / 100)), null = no limit;
 *   over     = counted > limit; sample = up to SKIP_SAMPLE titles of the counted skips (only when over).
 */
export function checkSkipBudget(step, parsed, counts = summarizeTests(parsed)) {
  const declaredRe = step.expectSkipped ? new RegExp(step.expectSkipped) : null;
  const skipped = parsed.flatMap((p) => p.tests.filter((t) => t.status === "skipped"));
  const counted = declaredRe ? skipped.filter((t) => !declaredRe.test(t.title || "") && !declaredRe.test(t.file || "")) : skipped;
  const total = counts.total;
  const limits = [];
  if (Number.isInteger(step.maxSkipped) && step.maxSkipped >= 0) limits.push({ max: step.maxSkipped, label: `${step.maxSkipped}` });
  if (typeof step.maxSkippedPct === "number" && Number.isFinite(step.maxSkippedPct)) {
    const max = Math.floor((total * step.maxSkippedPct) / 100 + 1e-9);
    limits.push({ max, label: `${step.maxSkippedPct}% of ${total} = ${max}` });
  }
  const limit = limits.length ? limits.reduce((a, b) => (b.max < a.max ? b : a)) : null;
  const r = {
    skipped: skipped.length, declared: skipped.length - counted.length, counted: counted.length,
    pct: total ? Math.round((counted.length / total) * 1000) / 10 : 0,
    limit: limit ? limit.max : null, limitLabel: limit ? limit.label : null,
    over: !!limit && counted.length > limit.max, sample: [],
  };
  // distinct titles: Playwright lists one entry per project (chromium, mobile …) for the same spec
  if (r.over) r.sample = [...new Set(counted.map((t) => t.title || t.file || "(untitled)"))].slice(0, SKIP_SAMPLE);
  return r;
}

// ---------- per-checkout test stack ----------
/**
 * Identity of this checkout's test stack (docker/compose.test.yml reads FORGE_TEST_NAME / FORGE_TEST_DB_PORT).
 * Derived from the checkout path, so two Forge projects, or parallel builder worktrees of one project, never share
 * or tear down each other's test database. Values already set in the environment win (CI, user overrides).
 */
export function testStackEnv(root, env = process.env) {
  let real = root;
  try { real = fs.realpathSync.native(root); } catch { /* keep root */ }
  const h = createHash("sha256").update(process.platform === "win32" ? real.toLowerCase() : real).digest("hex");
  const name = env.FORGE_TEST_NAME || `forge-test-${h.slice(0, 10)}`;
  const port = env.FORGE_TEST_DB_PORT || String(freeOfExclusions(56000 + (parseInt(h.slice(10, 18), 16) % 4000), windowsExcludedPorts()));
  return { FORGE_TEST_NAME: name, FORGE_TEST_DB_PORT: port, TEST_DATABASE_URL: env.TEST_DATABASE_URL || `postgres://app:app@127.0.0.1:${port}/app_test` };
}

/** `netsh interface ipv4 show excludedportrange protocol=tcp` output → [[start, end], …] (the `*` marks administered ranges). */
export function parseExcludedPortRanges(text) {
  const out = [];
  for (const m of String(text || "").matchAll(/^\s*(\d+)\s+(\d+)\s*\*?\s*$/gm)) out.push([Number(m[1]), Number(m[2])]);
  return out;
}

/**
 * Windows reserves blocks of dynamic ports for Hyper-V/WinNAT that move at every boot; publishing a container port
 * inside one fails with "An attempt was made to access a socket in a way forbidden by its access permissions", which
 * reads like a Docker fault (taxnews lost a run to it). The derived port steps past such a block, deterministically for
 * a given boot, so the stack keeps one identity across the steps of a run. No ranges ⇒ the port as is.
 */
export function freeOfExclusions(port, ranges = []) {
  let p = port;
  for (let guard = 0; guard < 100; guard += 1) {
    const hit = ranges.find(([a, b]) => p >= a && p <= b);
    if (!hit) return p;
    p = hit[1] + 1;
  }
  return p;
}

let excludedCache = null;
/** The excluded TCP port ranges of this Windows boot (read once per process); [] elsewhere or when netsh fails. */
export function windowsExcludedPorts({ platform = process.platform, run = defaultRun } = {}) {
  if (platform !== "win32") return [];
  if (excludedCache && run === defaultRun) return excludedCache;
  let ranges = [];
  try { ranges = parseExcludedPortRanges(run("netsh", ["interface", "ipv4", "show", "excludedportrange", "protocol=tcp"]).stdout); } catch { ranges = []; }
  if (run === defaultRun) excludedCache = ranges;
  return ranges;
}

/** Runner behind every diagnostic shell call (injectable in tests): ⇒ { status, stdout }. Never throws on exit codes. */
export function defaultRun(cmd, args, timeoutMs = 15000) {
  const r = spawnSync(cmd, args, { encoding: "utf8", windowsHide: true, timeout: timeoutMs });
  return { status: r.status, stdout: String(r.stdout || "") };
}

// ---------- environment diagnostics (2.5.0) ----------
// taxnews (2.3.0) failed e2e/Lighthouse seven times in a row before anyone looked at the machine: the laptop was on
// battery (CPU at 40-65 % of nominal) and Playwright's x64 Chromium ran emulated on a Windows ARM64 laptop. The gate
// now prints those facts next to such a failure, and picks a native browser on Windows ARM64 by itself.
export const PE_MACHINES = { 0x14c: "x86", 0x8664: "x64", 0xaa64: "arm64", 0x1c4: "arm" };
/** Machine type of a PE image (Windows .exe) from its first bytes: the uint16 after "PE\0\0" at e_lfanew. null = not PE. */
export function peMachine(buf) {
  if (!buf || buf.length < 0x40 || buf[0] !== 0x4d || buf[1] !== 0x5a) return null; // "MZ"
  const off = buf.readUInt32LE(0x3c);
  if (off + 6 > buf.length || buf.toString("latin1", off, off + 4) !== "PE\0\0") return null;
  return buf.readUInt16LE(off + 4);
}
/** peMachine of a file on disk (reads the first 4 KiB). null when unreadable or not PE. */
export function readPeMachine(file) {
  let fd;
  try {
    fd = fs.openSync(file, "r");
    const buf = Buffer.alloc(4096);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    return peMachine(buf.subarray(0, n));
  } catch { return null; } finally { if (fd !== undefined) { try { fs.closeSync(fd); } catch { /* ignore */ } } }
}
export const machineName = (m) => (m == null ? "unknown" : PE_MACHINES[m] || `0x${m.toString(16)}`);

/** `(Get-CimInstance Win32_Battery).BatteryStatus` output → power state. No battery ⇒ desktop; 1/4/5 = discharging. */
export function parseBatteryStatus(stdout) {
  const codes = String(stdout || "").split(/\r?\n/).map((l) => l.trim()).filter((l) => /^\d+$/.test(l)).map(Number);
  if (!codes.length) return "AC/desktop";
  return codes.some((c) => c === 1 || c === 4 || c === 5) ? "battery (discharging)" : "AC";
}
/** Get-Counter "% Processor Performance" cooked value → "57 % of nominal" (above 100 = turbo); n/a when unreadable. */
export function parseCpuPerformance(stdout) {
  const m = /(\d+(?:[.,]\d+)?)/.exec(String(stdout || "").trim());
  if (!m) return "n/a";
  const v = Number(m[1].replace(",", "."));
  return Number.isFinite(v) ? `${Math.round(v)} % of nominal` : "n/a";
}

/** Playwright's own chromium on Windows (`%LOCALAPPDATA%\ms-playwright\chromium-<rev>\chrome-win64\chrome.exe`, newest revision). */
export function playwrightChromium({ env = process.env, readdir = (d) => fs.readdirSync(d), exists = fs.existsSync } = {}) {
  const base = env.PLAYWRIGHT_BROWSERS_PATH && env.PLAYWRIGHT_BROWSERS_PATH !== "0" ? env.PLAYWRIGHT_BROWSERS_PATH
    : env.LOCALAPPDATA ? path.win32.join(env.LOCALAPPDATA, "ms-playwright") : null;
  if (!base) return null;
  let names = [];
  try { names = readdir(base); } catch { return null; }
  const revs = names.map((n) => /^chromium-(\d+)$/.exec(n)).filter(Boolean).sort((a, b) => Number(b[1]) - Number(a[1]));
  for (const m of revs) {
    for (const sub of ["chrome-win64", "chrome-win"]) {
      const p = path.win32.join(base, m[0], sub, "chrome.exe");
      if (exists(p)) return p;
    }
  }
  return null;
}

export const NATIVE_BROWSERS = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
];
/**
 * On Windows ARM64 with CHROME_PATH unset: the first installed Chrome/Edge that is an ARM64 image (a Chrome install can
 * still be the x64 build, hence the PE check). Elsewhere, or when CHROME_PATH is set, null: the caller's choice stands.
 */
export function findNativeBrowser({ platform = process.platform, arch = process.arch, env = process.env, exists = fs.existsSync, machineOf = readPeMachine } = {}) {
  if (platform !== "win32" || arch !== "arm64" || env.CHROME_PATH) return null;
  return NATIVE_BROWSERS.find((p) => exists(p) && machineOf(p) === 0xaa64) || null;
}

/** Steps whose failure can come from the machine rather than the code (browser timing, rendering, scores). */
export const ENV_SENSITIVE = /e2e|lighthouse|visual/i;

/**
 * Lines of the `environment:` block. Every probe is isolated: one that fails prints "n/a" and never throws.
 * Injectable: platform, arch, env, run (shell runner), loadavg, cpus, machineOf (PE reader), chromium (Playwright finder).
 */
export function environmentLines({
  platform = process.platform, arch = process.arch, env = process.env, run = defaultRun,
  loadavg = () => os.loadavg(), cpus = () => os.cpus().length, machineOf = readPeMachine, chromium = () => playwrightChromium({ env }),
} = {}) {
  const lines = [`  platform: ${platform} ${arch}`];
  const probe = (label, fn) => { let v; try { v = fn(); } catch { v = "n/a"; } lines.push(`  ${label}: ${v || "n/a"}`); };
  const ps = (command) => { const r = run("powershell", ["-NoProfile", "-Command", command]); if (r.status !== 0) throw new Error("powershell failed"); return r.stdout; };
  if (platform === "win32") {
    probe("power", () => parseBatteryStatus(ps("(Get-CimInstance Win32_Battery).BatteryStatus")));
    probe("cpu performance", () => parseCpuPerformance(ps("(Get-Counter '\\Processor Information(_Total)\\% Processor Performance' -MaxSamples 1).CounterSamples[0].CookedValue")));
  } else {
    probe("load average (1 min)", () => `${loadavg()[0].toFixed(2)} on ${cpus()} CPU(s)`);
  }
  lines.push(`  CHROME_PATH: ${env.CHROME_PATH ? `set (${env.CHROME_PATH})` : "not set"}`);
  if (platform === "win32" && arch === "arm64") {
    probe("browser", () => {
      const p = env.CHROME_PATH || chromium();
      if (!p) return "n/a (CHROME_PATH unset and no Playwright chromium found)";
      const m = machineOf(p);
      const kind = m === 0xaa64 ? "arm64 (native)" : m == null ? "unknown machine type" : `${machineName(m)} (emulated)`;
      const hint = m != null && m !== 0xaa64 ? " — install Chrome/Edge for ARM64 or point CHROME_PATH at a native browser" : "";
      return `${p} — ${kind}${env.CHROME_PATH ? "" : " (Playwright's chromium)"}${hint}`;
    });
  }
  return lines;
}

// ---------- streak guard (2.5.0) ----------
export const STREAK_LIMIT = 3;
/** .forge/gate/history.jsonl → entries (unreadable lines skipped). */
export function readHistory(root) {
  let text = "";
  try { text = fs.readFileSync(path.join(root, ".forge/gate/history.jsonl"), "utf8"); } catch { return []; }
  const out = [];
  for (const l of text.split(/\r?\n/)) { if (!l.trim()) continue; try { out.push(JSON.parse(l)); } catch { /* skip */ } }
  return out;
}
/** The failing required steps of a history entry (optional, advisory and skipped steps never are), sorted by id. */
const failingRequired = (h) => (Array.isArray(h?.steps) ? h.steps : [])
  .filter((s) => s && !s.ok && s.required !== false && !s.advisory && !s.skipped && typeof s.id === "string")
  .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
/**
 * Identity of one failure (2.6.0): the level, the failing required step ids and, where the runner report gave one, the
 * first failing test title of each step (`firstFailure`). Two runs with the same key failed the same way, whatever
 * the tree: "full|lighthouse:AC-PERF-1 /login scores at least 90". Entries written before 2.6.0 key on the ids only.
 */
export function failKey(h) {
  return [h?.level || "?", ...failingRequired(h).map((s) => (s.firstFailure ? `${s.id}:${s.firstFailure}` : s.id))].join("|");
}
/**
 * The current failure streak of `level` (2.6.0): the most recent complete local runs of that level (red-proof, --only
 * and CI runs never count), counted back while they failed with the same failKey as the latest one. A pass of that
 * level, or a run that failed another way, ends it; the working tree does not matter. Keyed on the tree (2.5.0), every
 * edit reset the guard, so a fix-and-rerun loop on one step was never stopped: taxnews paid seven full runs for one
 * Lighthouse budget, about 10 million tokens. ⇒ { count, runs: [entries, oldest first], stepIds, key }.
 */
export function failStreak(history, level) {
  const runs = [];
  const relevant = history.filter((h) => h && h.level === level && !h.redProof && !(Array.isArray(h.only) && h.only.length) && !h.ci);
  let key = null;
  for (let i = relevant.length - 1; i >= 0; i--) {
    const h = relevant[i];
    if (h.result !== "fail") break;
    const k = failKey(h);
    if (key === null) key = k; else if (k !== key) break;
    runs.unshift(h);
  }
  const stepIds = [...new Set(runs.flatMap((h) => failingRequired(h).map((s) => s.id)))];
  return { count: runs.length, runs, stepIds, key };
}

/**
 * Throughput env (1.3.0): inside a linked worktree the turbo cache is the main checkout's (identical files hit;
 * TURBO_CACHE_DIR), FORGE_TEST_WORKERS caps vitest workers for integration tests and FORGE_TEST_SCHEMA_PREFIX names
 * the per-worker Postgres schema (<prefix><VITEST_POOL_ID>). Values already set in the environment win.
 */
export function extraEnv(root, env = process.env) {
  const out = {};
  const common = git(root, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  if (common.status === 0) {
    const c = common.stdout.trim().replace(/[\\/]+$/, "");
    if (/[\\/]\.git$/.test(c)) {
      let main = path.resolve(path.dirname(c)); try { main = fs.realpathSync.native(main); } catch { /* keep */ }
      let real = path.resolve(root); try { real = fs.realpathSync.native(real); } catch { /* keep */ }
      const same = process.platform === "win32" ? main.toLowerCase() === real.toLowerCase() : main === real;
      if (!same) { out.TURBO_CACHE_DIR = env.TURBO_CACHE_DIR || path.join(main, ".turbo", "cache"); out.FORGE_MAIN_WORKTREE = main; }
    }
  }
  out.FORGE_TEST_WORKERS = env.FORGE_TEST_WORKERS || String(Math.max(1, Math.min(4, os.cpus().length - 1)));
  out.FORGE_TEST_SCHEMA_PREFIX = env.FORGE_TEST_SCHEMA_PREFIX || "forge_w";
  return out;
}

// ---------- CLI parsing ----------
export function parseArgs(argv) {
  const r = { level: null, ci: false, only: null, files: null, redProof: false, all: false, help: false, error: null, env: false, hypothesis: null };
  if (argv[0] === "env") { if (argv.length > 1) r.error = "env takes no arguments"; r.env = true; return r; }
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--ci") r.ci = true;
    else if (a === "--red-proof") r.redProof = true;
    else if (a === "--all") r.all = true;
    else if (a === "-h" || a === "--help") r.help = true;
    else if (a === "--hypothesis" || a.startsWith("--hypothesis=")) {
      const v = a === "--hypothesis" ? argv[++i] : a.slice(13);
      if (!v || !v.trim() || v.startsWith("--")) { r.error = "--hypothesis needs the one cause this run tests, in words"; return r; }
      r.hypothesis = v.trim();
    }
    else if (a === "--files" || a.startsWith("--files=")) {
      const v = a === "--files" ? argv[++i] : a.slice(8);
      if (!v || v.startsWith("--")) { r.error = "--files needs a comma-separated list of test files"; return r; }
      r.files = [...new Set(v.split(",").map((x) => x.trim().replace(/\\/g, "/").replace(/^\.\//, "")).filter(Boolean))];
      if (!r.files.length) { r.error = "--files needs a comma-separated list of test files"; return r; }
    }
    else if (a === "--only" || a.startsWith("--only=")) {
      const v = a === "--only" ? argv[++i] : a.slice(7);
      if (!v || v.startsWith("--")) { r.error = "--only needs a comma-separated list of step ids"; return r; }
      r.only = [...new Set(v.split(",").map((s) => s.trim()).filter(Boolean))];
      if (!r.only.length) { r.error = "--only needs a comma-separated list of step ids"; return r; }
    } else if (a.startsWith("-")) { r.error = `unknown flag: ${a}`; return r; }
    else pos.push(a);
  }
  if (pos.length > 1) { r.error = `expected one level, got: ${pos.join(" ")}`; return r; }
  r.level = pos[0] ?? "quick";
  if (!LEVELS.includes(r.level)) r.error = `unknown level "${r.level}" (expected ${LEVELS.join("|")})`;
  if (r.files && !r.only) r.error = "--files is a targeted run and needs --only <steps> (e.g. --only unit,integration)";
  if (r.all && !r.redProof) r.error = "--all goes with --red-proof (it turns the automatic targeting off)";
  if (r.all && r.files) r.error = "--all and --files contradict each other";
  return r;
}

// ---------- config ----------
export function loadConfig(root) {
  const file = path.join(root, "forge.gate.json");
  let cfg;
  try { cfg = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { return { error: `cannot read forge.gate.json: ${e.message}` }; }
  if (!cfg || !Array.isArray(cfg.steps)) return { error: "forge.gate.json: \"steps\" must be an array" };
  const ids = new Set();
  for (const [i, s] of cfg.steps.entries()) {
    const where = `forge.gate.json steps[${i}]${s && s.id ? ` (${s.id})` : ""}`;
    if (!s || typeof s.id !== "string" || !/^[\w.:-]+$/.test(s.id)) return { error: `${where}: id must be a simple string` };
    if (ids.has(s.id)) return { error: `${where}: duplicate id` };
    ids.add(s.id);
    if (!LEVELS.includes(s.level)) return { error: `${where}: level must be one of ${LEVELS.join("|")}` };
    if (typeof s.cmd !== "string" || !s.cmd.trim()) return { error: `${where}: cmd must be a non-empty string` };
    if (s.platform != null && !PLATFORMS.includes(s.platform)) return { error: `${where}: platform must be one of ${PLATFORMS.join("|")}` };
    if (s.reports != null && !/^[\w-]+$/.test(s.reports)) return { error: `${where}: reports must be a report kind such as unit|integration|e2e|mobile|lighthouse` };
    if (s.failIfLogMatches != null) { try { new RegExp(s.failIfLogMatches); } catch { return { error: `${where}: failIfLogMatches is not a valid regex` }; } }
    for (const k of ["filesMatch", "retryOn"]) if (s[k] != null) { if (typeof s[k] !== "string") return { error: `${where}: ${k} must be a regex string` }; try { new RegExp(s[k]); } catch { return { error: `${where}: ${k} is not a valid regex` }; } }
    if (s.filesCmd != null && (typeof s.filesCmd !== "string" || !s.filesCmd.trim())) return { error: `${where}: filesCmd must be a non-empty command template` };
    if (s.advisory != null && typeof s.advisory !== "boolean") return { error: `${where}: advisory must be true or false` };
    if (s.advisory === true && s.required === true) return { error: `${where}: an advisory step never fails the gate — drop "required": true or "advisory": true` };
    if (s.turboAffected != null && typeof s.turboAffected !== "boolean") return { error: `${where}: turboAffected must be true or false` };
    if (s.turboAffected === true && !/\bturbo\s+run\b/.test(s.cmd)) return { error: `${where}: turboAffected needs a "turbo run …" command (the gate appends --affected to it)` };
    if (s.requiresAny != null && !(Array.isArray(s.requiresAny) && s.requiresAny.every((c) => typeof c === "string"))) return { error: `${where}: requiresAny must be an array of command names` };
    if (s.retries != null && !(Number.isInteger(s.retries) && s.retries >= 0)) return { error: `${where}: retries must be a non-negative integer` };
    if (s.retryBackoffSec != null && !(typeof s.retryBackoffSec === "number" && s.retryBackoffSec >= 0)) return { error: `${where}: retryBackoffSec must be a non-negative number` };
    for (const k of ["maxSkipped", "maxSkippedPct", "expectSkipped"]) {
      if (s[k] != null && s.reports == null) return { error: `${where}: ${k} needs "reports" (the skip budget is read from the runner reports)` };
    }
    if (s.maxSkipped != null && !(Number.isInteger(s.maxSkipped) && s.maxSkipped >= 0)) return { error: `${where}: maxSkipped must be a non-negative integer` };
    if (s.maxSkippedPct != null && !(typeof s.maxSkippedPct === "number" && Number.isFinite(s.maxSkippedPct) && s.maxSkippedPct >= 0 && s.maxSkippedPct <= 100)) return { error: `${where}: maxSkippedPct must be a number from 0 to 100` };
    if (s.expectSkipped != null) {
      if (typeof s.expectSkipped !== "string" || !s.expectSkipped) return { error: `${where}: expectSkipped must be a non-empty regex string` };
      try { new RegExp(s.expectSkipped); } catch { return { error: `${where}: expectSkipped is not a valid regex` }; }
    }
  }
  return { cfg };
}

// ---------- environment ----------
/**
 * Resolve the bash executable. On Windows never rely on PATH: `bash` there is often
 * C:\Windows\System32\bash.exe (the WSL launcher). Order: FORGE_BASH → CLAUDE_CODE_GIT_BASH_PATH →
 * Git install root derived from `git --exec-path` → standard Git for Windows locations.
 * Returns { path, source } or { error }.
 */
export function resolveBash({ platform = process.platform, env = process.env, existsSync = fs.existsSync, gitExecPath, runnable } = {}) {
  if (platform !== "win32") return { path: "bash", source: "PATH" };
  const P = path.win32;
  const isWsl = (p) => /\\windows\\(system32|sysnative|syswow64)\\bash\.exe$/i.test(P.normalize(p));
  const isRunnable = runnable || ((p) => {
    try {
      const r = spawnSync(p, ["-c", "exit 0"], { encoding: "utf8", windowsHide: true, timeout: 3000 });
      return r.status === 0;
    } catch {
      return false;
    }
  });
  const tried = [];
  const ok = (p, source) => {
    if (!p) return null;
    tried.push(`${source}=${p}`);
    if (isWsl(p) || !existsSync(p) || !isRunnable(p)) return null;
    return { path: p, source };
  };
  const hit = ok(env.FORGE_BASH, "FORGE_BASH") || ok(env.CLAUDE_CODE_GIT_BASH_PATH, "CLAUDE_CODE_GIT_BASH_PATH");
  if (hit) return hit;
  let exec = null;
  try {
    exec = gitExecPath ? gitExecPath() : spawnSync("git", ["--exec-path"], { encoding: "utf8", windowsHide: true }).stdout;
  } catch { exec = null; }
  if (exec && exec.trim()) {
    let dir = P.normalize(exec.trim());
    for (let i = 0; i < 8; i++) {
      const r = ok(P.join(dir, "bin", "bash.exe"), "git --exec-path");
      if (r) return r;
      const up = P.dirname(dir);
      if (up === dir) break;
      dir = up;
    }
  }
  const candidates = [
    env.ProgramFiles && P.join(env.ProgramFiles, "Git", "bin", "bash.exe"),
    "C:\\Program Files\\Git\\bin\\bash.exe",
    env["ProgramFiles(x86)"] && P.join(env["ProgramFiles(x86)"], "Git", "bin", "bash.exe"),
    env.LOCALAPPDATA && P.join(env.LOCALAPPDATA, "Programs", "Git", "bin", "bash.exe"),
  ];
  for (const c of candidates) { const r = ok(c, "default location"); if (r) return r; }
  // Fail clearly: existing gate commands use Bash syntax.
  return { error: "Git Bash not found or not runnable. Set FORGE_BASH to a working bash.exe; Bash gate commands cannot safely run in cmd.exe." };
}

const git = (cwd, args, env) => spawnSync("git", args, { cwd, encoding: "utf8", windowsHide: true, env: env || process.env, maxBuffer: 64 * 1024 * 1024 });

/**
 * Working-tree hash (contract C4; identical algorithm in stop-gate/forge-state): copy the index to a
 * temp file, `git add -A` + `git write-tree` against it, return the tree sha. Not a git repo → null.
 */
export function workingTreeHash(root) {
  const top = git(root, ["rev-parse", "--show-toplevel"]);
  if (top.status !== 0) return null;
  const repo = top.stdout.trim();
  const idx = git(repo, ["rev-parse", "--git-path", "index"]);
  if (idx.status !== 0) return null;
  const indexPath = path.resolve(repo, idx.stdout.trim());
  const tmp = path.join(os.tmpdir(), `forge-index-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  try {
    if (fs.existsSync(indexPath)) fs.copyFileSync(indexPath, tmp);
    const env = { ...process.env, GIT_INDEX_FILE: tmp };
    if (git(repo, ["add", "-A"], env).status !== 0) return null;
    const w = git(repo, ["write-tree"], env);
    return w.status === 0 ? w.stdout.trim() || null : null;
  } finally {
    for (const f of [tmp, `${tmp}.lock`]) { try { fs.rmSync(f, { force: true }); } catch { /* ignore */ } }
  }
}

export function headSha(root) {
  const r = git(root, ["rev-parse", "--verify", "-q", "HEAD"]);
  return r.status === 0 ? r.stdout.trim() || null : null;
}

/** .forge/state.json (or its committed snapshot, or the main worktree's copy). {} when absent. */
export function readState(root) {
  const candidates = [path.join(root, ".forge/state.json"), path.join(root, ".forge/state.snapshot.json")];
  const common = git(root, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  if (common.status === 0) {
    const c = common.stdout.trim().replace(/[\\/]+$/, "");
    if (/[\\/]\.git$/.test(c)) candidates.push(path.join(path.dirname(c), ".forge/state.json"));
  }
  for (const f of candidates) {
    try { return JSON.parse(fs.readFileSync(f, "utf8")) || {}; } catch { /* next */ }
  }
  return {};
}

export function platformRequired(platform, state, root) {
  const list = Array.isArray(state.platforms) ? state.platforms : [];
  if (platform === "api") return list.includes("api") || fs.existsSync(path.join(root, "apps/api"));
  return list.includes(platform);
}

export function commandExists(bash, name) {
  if (!name || typeof name !== "string") return false;
  if (!/^[\w.+-]+$/.test(name)) return false;
  if (process.platform === "win32") {
    if (bash && !bash.toLowerCase().endsWith("cmd.exe")) {
      try {
        const r = spawnSync(bash, ["-c", `command -v ${name}`], { encoding: "utf8", windowsHide: true, timeout: 3000 });
        if (r.status === 0 && !!r.stdout.trim()) return true;
      } catch { /* fallback */ }
    }
    try {
      const wr = spawnSync("where.exe", [name], { encoding: "utf8", windowsHide: true, timeout: 3000 });
      if (wr.status === 0 && wr.stdout.trim()) return true;
    } catch { /* fallback */ }
    const pathext = (process.env.PATHEXT || ".COM;.EXE;.BAT;.CMD;.PS1").split(";");
    const dirs = (process.env.PATH || "").split(path.delimiter);
    for (const d of dirs) {
      if (!d) continue;
      const base = path.join(d, name);
      if (fs.existsSync(base)) return true;
      for (const ext of pathext) {
        if (fs.existsSync(base + ext)) return true;
      }
    }
    return false;
  }
  try {
    const r = spawnSync(bash || "sh", ["-c", `command -v ${name}`], { encoding: "utf8", windowsHide: true, timeout: 5000 });
    return r.status === 0 && !!r.stdout.trim();
  } catch {
    return false;
  }
}

/** A step whose failure fails the gate: not `required: false`, not `advisory: true` (an advisory step is never required). */
export const isRequired = (s) => s.required !== false && s.advisory !== true;

/**
 * GAT-5 (2.6.0): the base of an affected-only quick run, or null. Only at level quick, only for a local run (CI runs
 * everything) that is not a red proof, and only while a build wave is open ("tests" or "building") with a recorded
 * start commit that exists. Turborepo's --affected compares against `main` by default, which inside a builder worktree
 * or mid-wave is the wrong base: TURBO_SCM_BASE points it at the wave start instead. ⇒ { base, wave } | null.
 */
export function affectedBase(root, state, { level, ci, redProof }) {
  if (level !== "quick" || ci || redProof) return null;
  const n = state?.build?.wave;
  const w = n == null ? null : state.build?.waves?.[String(n)];
  if (!w || typeof w.startSha !== "string" || !/^[0-9a-f]{7,64}$/i.test(w.startSha) || !["tests", "building"].includes(w.status)) return null;
  if (git(root, ["cat-file", "-e", `${w.startSha}^{commit}`]).status !== 0) return null;
  return { base: w.startSha, wave: n };
}

/**
 * Decide per selected step: run, skip (with reason), na (not applicable: a `when` path does not exist and the
 * project does not target the step's platform) or fail before running (platform-required file missing).
 */
export function planSteps(cfg, level, only, ctx) {
  const max = LEVELS.indexOf(level);
  const inLevel = cfg.steps.filter((s) => LEVELS.indexOf(s.level) <= max);
  if (only) {
    const unknown = only.filter((id) => !inLevel.some((s) => s.id === id));
    if (unknown.length) return { error: `--only: no such step at level ${level}: ${unknown.join(", ")}` };
  }
  const plan = [];
  for (const s of inLevel) {
    if (only && !only.includes(s.id)) continue;
    const when = s.when == null ? [] : Array.isArray(s.when) ? s.when : [s.when];
    const missing = when.find((w) => !fs.existsSync(path.join(ctx.root, w)));
    if (missing) {
      if (s.platform && platformRequired(s.platform, ctx.state, ctx.root)) {
        plan.push({ step: s, action: "fail", reason: `${missing} missing — required for ${s.platform} platform` });
      } else {
        // 2.4.0: the step cannot apply to this project (no such file, or a platform the project does not target).
        const why = s.platform ? ` (platform ${s.platform} not targeted)` : "";
        plan.push({ step: s, action: "na", reason: `${missing} not found${why}` });
      }
      continue;
    }
    const reqs = Array.isArray(s.requires) ? s.requires : s.requires ? [s.requires] : [];
    const exists = ctx.commandExists || commandExists.bind(null, ctx.bash);
    const absent = reqs.filter((c) => !exists(c));
    if (absent.length) {
      const reason = `${absent.join(", ")} not installed`;
      plan.push({ step: s, action: isRequired(s) ? "fail" : "skip", reason });
      continue;
    }
    const any = Array.isArray(s.requiresAny) ? s.requiresAny : [];
    if (any.length && !any.some((c) => exists(c))) {
      plan.push({ step: s, action: isRequired(s) ? "fail" : "skip", reason: `none of ${any.join(", ")} is installed` });
      continue;
    }
    if (ctx.files && s.filesCmd) {
      const re = s.filesMatch ? new RegExp(s.filesMatch) : null;
      const mine = ctx.files.filter((p) => !re || re.test(p));
      if (!mine.length) { plan.push({ step: s, action: "skip", reason: "no listed file matches filesMatch" }); continue; }
      plan.push({ step: s, action: "run", files: mine });
      continue;
    }
    plan.push({ step: s, action: "run" });
  }
  return { plan };
}

/**
 * Tests-first files of the open wave for a --red-proof run without --files (2.4.0): the files changed since the
 * wave's "wave start" commit (committed, staged, modified or untracked) that a step's `filesMatch` selects, in the
 * steps of the requested level (and of --only, when given). Kilo-club spent 34 complete runs and notary-ai 26 on
 * proofs a targeted run gives in seconds, so the targeted run is the default and --all is the exception.
 * ⇒ { files, only, above } or { reason, above } when there is nothing to target (the caller then runs the whole tier).
 */
export function redProofTargets(root, state, cfg, level, only) {
  const n = state?.build?.wave;
  const w = n == null ? null : state.build?.waves?.[String(n)];
  if (!w || typeof w.startSha !== "string" || !w.startSha) return { reason: "no open build wave with a start commit in .forge/state.json", above: [] };
  if (w.status && w.status !== "tests") return { reason: `wave ${n} is "${w.status}", not "tests"`, above: [] };
  const diff = git(root, ["-c", "core.quotepath=false", "diff", "--name-only", "--diff-filter=ACMR", w.startSha]);
  if (diff.status !== 0) return { reason: `git diff against the wave start ${w.startSha.slice(0, 12)} failed`, above: [] };
  const untracked = git(root, ["-c", "core.quotepath=false", "ls-files", "--others", "--exclude-standard"]);
  const listed = [...diff.stdout.split(/\r?\n/), ...(untracked.status === 0 ? untracked.stdout.split(/\r?\n/) : [])];
  // same safety rule as --files: a path that could end or expand the quoted shell string is never interpolated
  const names = [...new Set(listed.map((x) => x.trim().replace(/\\/g, "/")).filter(Boolean))]
    .filter((x) => !UNSAFE_PATH.test(x) && fs.existsSync(path.join(root, x)));
  const max = LEVELS.indexOf(level);
  const files = new Set(); const ids = []; const above = [];
  for (const st of cfg.steps) {
    if (!st.filesCmd || !st.filesMatch || (only && !only.includes(st.id))) continue; // no filesMatch ⇒ the step would claim every file
    const re = new RegExp(st.filesMatch);
    const mine = names.filter((x) => re.test(x));
    if (!mine.length) continue;
    if (LEVELS.indexOf(st.level) > max) { above.push(st.id); continue; }
    ids.push(st.id);
    for (const x of mine) files.add(x);
  }
  if (!ids.length) {
    return { reason: above.length ? `the tests-first files belong to steps above level ${level} (${above.join(", ")})` : "no file changed since the wave start that a gate step can target", above };
  }
  return { files: [...files].sort(), only: ids, above };
}

// ---------- process control ----------
const running = new Set();

export function killTree(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) {
    // already exited: on POSIX still sweep its process group (background leftovers holding ports)
    if (child && process.platform !== "win32") { try { process.kill(-child.pid, "SIGKILL"); } catch { /* gone */ } }
    return;
  }
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
  } else {
    try { process.kill(-child.pid, "SIGTERM"); } catch { /* gone */ }
    setTimeout(() => { try { process.kill(-child.pid, "SIGKILL"); } catch { /* gone */ } }, 3000).unref();
  }
}

function onSignal(sig) {
  for (const c of running) killTree(c);
  process.exit(sig === "SIGINT" ? 130 : 143);
}

function deleteReports(root, kind) {
  for (const f of findReportFiles(root, kind)) { try { fs.rmSync(f, { force: true }); } catch { /* ignore */ } }
}

/** Nearest ancestor directory of a project-relative file that holds a package.json ("." when only the root does). */
export function packageOf(root, rel) {
  let dir = path.posix.dirname(rel.replace(/\\/g, "/"));
  while (dir && dir !== ".") {
    if (fs.existsSync(path.join(root, dir, "package.json"))) return dir;
    const up = path.posix.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return ".";
}
/** Expand a step's filesCmd for the listed files, one command per package, joined with &&. */
export function filesCommand(root, template, files) {
  const groups = new Map();
  for (const f of files) { const pkg = packageOf(root, f); if (!groups.has(pkg)) groups.set(pkg, []); groups.get(pkg).push(f); }
  const parts = [];
  for (const [pkg, list] of groups) {
    const relFiles = list.map((f) => (pkg === "." ? f : path.posix.relative(pkg, f))).map((f) => `"${f}"`).join(" ");
    parts.push(template.replaceAll("{pkg}", pkg === "." ? "." : `./${pkg}`).replaceAll("{files}", relFiles));
  }
  return parts.length === 1 ? parts[0] : parts.map((p) => `( ${p} )`).join(" && ");
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const MAX_FAILED_FILES = 20;
/**
 * What a failed step's reports say about its failure (2.6.0), from [[reportFile, parsed], …]:
 *   firstFailure  = the first failing test title, else the first suite error (200 chars): the streak guard's signature;
 *   failedFiles   = the project-relative test files of every failing test, only when each one resolves to an existing
 *                   file the step's `filesMatch` selects and the step has a `filesCmd` (so `--files` can re-run them);
 *                   vitest/jest write absolute paths, Playwright paths relative to its testDir, tried from the root and
 *                   from the report's package (<pkg>/.forge-report/<kind>.json); one unresolved test ⇒ no list;
 *   failedFormats = the report formats that had failures (Playwright gets its own --last-failed hint).
 */
export function failureFacts(root, step, byReport) {
  const out = {};
  const failedTests = [];
  const errors = [];
  const formats = new Set();
  for (const [file, p] of byReport) {
    const pkg = path.dirname(path.dirname(file));
    const bad = p.tests.filter((t) => t.status === "failed");
    if (bad.length || p.errors.length) formats.add(p.format);
    for (const t of bad) failedTests.push({ t, pkg });
    errors.push(...p.errors);
  }
  const first = failedTests[0]?.t.title || errors[0];
  if (first) out.firstFailure = String(first).replace(/\s+/g, " ").trim().slice(0, 200);
  if (formats.size) out.failedFormats = [...formats].sort();
  if (!step.filesCmd || !failedTests.length || errors.length) return out;
  const re = step.filesMatch ? new RegExp(step.filesMatch) : null;
  const rel = (abs) => path.relative(root, abs).replace(/\\/g, "/");
  const files = new Set();
  for (const { t, pkg } of failedTests) {
    const f = String(t.file || "");
    if (!f) return out;
    const cands = path.isAbsolute(f) ? [rel(f)] : [f.replace(/\\/g, "/"), rel(path.join(pkg, f))];
    const hit = cands.find((c) => c && !c.startsWith("../") && !path.isAbsolute(c) && !UNSAFE_PATH.test(c) && (!re || re.test(c)) && fs.existsSync(path.join(root, c)));
    if (!hit) return out;
    files.add(hit);
  }
  if (files.size <= MAX_FAILED_FILES) out.failedFiles = [...files].sort();
  return out;
}

/**
 * GAT-1 (2.6.0): the lines that tell how to re-run only what failed, for a failed complete full/release run. One
 * full run costs as much as the whole fix loop it belongs to (taxnews: seven full runs for one Lighthouse budget), so
 * the loop is: fix, verify with --only (and --files where the reports name the failing test files), then one complete
 * run. Optional, advisory and skipped steps are left out. ⇒ [] when nothing required failed.
 */
export function rerunHint(level, steps, cfgSteps = []) {
  const failed = steps.filter((r) => !r.ok && r.required && !r.advisory && !r.skipped);
  if (!failed.length) return [];
  const ids = failed.map((r) => r.id).join(",");
  const lines = [`re-run only the failed steps: node scripts/gate.mjs ${level} --only ${ids}`];
  const withFiles = failed.filter((r) => Array.isArray(r.failedFiles) && r.failedFiles.length);
  const filesCapable = (r) => cfgSteps.some((s) => s.id === r.id && s.filesCmd);
  // --files skips a filesCmd step none of whose files is listed, so it is offered only when every such failed step named its files
  if (withFiles.length && failed.every((r) => withFiles.includes(r) || !filesCapable(r))) {
    lines.push(`  only the failing test files: node scripts/gate.mjs ${level} --only ${ids} --files ${[...new Set(withFiles.flatMap((r) => r.failedFiles))].join(",")}`);
  }
  if (failed.some((r) => Array.isArray(r.failedFormats) && r.failedFormats.includes("playwright"))) {
    lines.push("  Playwright alone (test stack up, outside the gate): `playwright test --last-failed` re-runs only the tests that failed in its last run (Playwright 1.44+).");
  }
  lines.push(`A partial run verifies the fix fast but never counts at a checkpoint (wave commit, cr close, release check): once it is green, run "node scripts/gate.mjs ${level}" once.`);
  return lines;
}

async function runStepAttempts(entry, ctx) {
  const s = entry.step;
  const retries = Number.isInteger(s.retries) && s.retries > 0 && s.retryOn ? s.retries : 0;
  const backoff = typeof s.retryBackoffSec === "number" && s.retryBackoffSec >= 0 ? s.retryBackoffSec : 5;
  let res = null;
  for (let attempt = 1; ; attempt++) {
    res = await runStepOnce(entry, ctx, attempt);
    res.attempts = attempt;
    if (res.ok || attempt > retries || res.timedOut) break;
    let log = ""; try { log = fs.readFileSync(path.join(ctx.logDir, `${s.id}.log`), "utf8"); } catch { /* none */ }
    const m = new RegExp(s.retryOn, "m").exec(log);
    if (!m) break;
    const wait = backoff * 2 ** (attempt - 1);
    fs.appendFileSync(path.join(ctx.logDir, `${s.id}.log`), `\n[gate] transient failure (matched "${m[0].trim().slice(0, 60)}"): retry ${attempt}/${retries} after ${wait}s\n`);
    await sleep(wait * 1000);
  }
  if (res.attempts > 1) { res.retried = res.attempts - 1; if (res.ok) res.flaky = true; }
  return res;
}

/** A turbo --affected run that selected no package: nothing to fail on, so the step re-runs whole (cached replays). */
const NOTHING_AFFECTED = /No tasks were executed|0 tests executed/;
async function runStep(entry, ctx) {
  let res = await runStepAttempts(entry, ctx);
  if (!entry.affected) return res;
  if (!res.ok && !res.timedOut && NOTHING_AFFECTED.test(res.reason || "")) {
    fs.appendFileSync(path.join(ctx.logDir, `${entry.step.id}.log`), `\n[gate] nothing affected since ${entry.affected.slice(0, 12)}: re-running the step on every package\n`);
    res = await runStepAttempts({ ...entry, affected: null, appendLog: true }, ctx);
    res.affectedFallback = "no package affected since the wave start: ran whole";
  } else res.affected = true;
  return res;
}

function runStepOnce(entry, ctx, attempt = 1) {
  const s = entry.step;
  const timeoutSec = Number(s.timeoutSec) > 0 ? Number(s.timeoutSec) : 600;
  const logPath = path.join(ctx.logDir, `${s.id}.log`);
  const isAcTrace = s.id === "ac-trace";
  if (s.reports) deleteReports(ctx.root, s.reports);
  if (isAcTrace) fs.rmSync(path.join(ctx.root, ".forge/gate/ac-trace.json"), { force: true });
  let cmd = s.cmd;
  if (isAcTrace && ctx.uptoWave != null) cmd += ` --upto-wave ${ctx.uptoWave}`;
  if (entry.files) cmd = filesCommand(ctx.root, s.filesCmd, entry.files);
  else if (entry.affected) cmd += " --affected"; // GAT-5: turboAffected steps only, at quick, with an open wave
  const env = { ...process.env, ...testStackEnv(ctx.root), ...extraEnv(ctx.root), ...(ctx.stepEnv || {}), FORCE_COLOR: "0", FORGE_GATE_LEVEL: ctx.level };
  // GAT-6: FORGE_AGENT=1 switches the test runners to a compact reporter that stops at the first failure, for an agent
  // reading its own package's run. The gate's steps (red proof included) always get the full output and every test.
  delete env.FORGE_AGENT;
  if (entry.affected) env.TURBO_SCM_BASE = entry.affected;
  if (ctx.ci) env.CI = "true";
  if (ctx.redProof) env.FORGE_RED_PROOF = "1";
  const t0 = Date.now();
  const append = attempt > 1 || !!entry.appendLog;
  let logStart = 0;
  if (append) { try { logStart = fs.statSync(logPath).size; } catch { logStart = 0; } }
  return new Promise((resolve) => {
    const fd = fs.openSync(logPath, append ? "a" : "w");
    if (attempt > 1) fs.writeSync(fd, `[gate] attempt ${attempt}\n`);
    if (entry.files) fs.writeSync(fd, `[gate] targeted run (--files): ${entry.files.join(" ")}\n[gate] ${cmd}\n`);
    if (entry.affected) fs.writeSync(fd, `[gate] affected-only (quick): TURBO_SCM_BASE=${entry.affected}\n[gate] ${cmd}\n`);
    let child;
    let timedOut = false;
    const finish = (code, spawnError) => {
      clearTimeout(timer);
      running.delete(child);
      if (child && process.platform !== "win32") killTree(child); // sweep leftovers in the group
      try { fs.closeSync(fd); } catch { /* ignore */ }
      if (spawnError) fs.appendFileSync(logPath, `\n[gate] failed to start: ${spawnError.message}\n`);
      const res = { id: s.id, ok: code === 0 && !timedOut && !spawnError, required: isRequired(s), secs: Math.round((Date.now() - t0) / 1000), timedOut, ...(entry.files ? { files: entry.files } : {}) };
      let reason = timedOut ? `timed out after ${timeoutSec}s` : spawnError ? `could not start: ${spawnError.message}` : code !== 0 ? `exit ${code}` : null;
      if (s.reports) {
        const files = findReportFiles(ctx.root, s.reports);
        const parsed = [];
        const bad = [];
        const byReport = [];
        for (const f of files) {
          try { const p = parseReportFile(f); parsed.push(p); byReport.push([f, p]); } catch (e) { bad.push(`${path.relative(ctx.root, f).replace(/\\/g, "/")}: ${e.message}`); }
        }
        res.tests = summarizeTests(parsed);
        Object.assign(res, failureFacts(ctx.root, s, byReport));
        const min = Number.isInteger(s.minTests) ? s.minTests : 1;
        const extra = [];
        if (bad.length) extra.push(`unreadable report ${bad.join("; ")}`);
        if (res.tests.failed > 0) extra.push(`${res.tests.failed} test(s) failed${code === 0 && !timedOut ? " although the command exited 0" : ""}`);
        else if (res.tests.passed < min) {
          extra.push(res.tests.passed === 0
            ? `0 tests executed${files.length ? "" : ` (no .forge-report/${s.reports}.json|xml written)`}`
            : `only ${res.tests.passed} test(s) passed, minTests is ${min}`);
        }
        const budget = checkSkipBudget(s, parsed, res.tests);
        if (budget.skipped > 0 || budget.limit != null) {
          res.skips = { counted: budget.counted, declared: budget.declared, pct: budget.pct, limit: budget.limit };
          if (budget.over) {
            res.skips.over = true;
            res.skips.sample = budget.sample;
            const excused = budget.declared ? `, ${budget.declared} declared by expectSkipped excused` : "";
            extra.push(`${budget.counted} of ${res.tests.total} tests skipped (limit ${budget.limitLabel}${excused})`);
            const more = budget.counted - budget.sample.length;
            fs.appendFileSync(logPath, `\n[gate] skipped tests over budget (${budget.counted} of ${res.tests.total}; limit ${budget.limitLabel}):\n${budget.sample.map((t) => `  skipped: ${t}`).join("\n")}${more > 0 ? `\n  … and ${more} more` : ""}\n`);
          }
        }
        if (extra.length) { res.ok = false; reason = [reason, ...extra].filter(Boolean).join("; "); }
        const list = parsed.flatMap((p) => p.errors);
        if (list.length) fs.appendFileSync(logPath, `\n[gate] report errors:\n${list.join("\n")}\n`);
      }
      if (res.ok && s.failIfLogMatches) {
        // this attempt's output only: an earlier attempt (retry, affected fallback) appended to the same log
        const text = fs.readFileSync(logPath).subarray(logStart).toString("utf8");
        const m = new RegExp(s.failIfLogMatches, "m").exec(text);
        if (m) { res.ok = false; reason = `log matched "${m[0].trim()}"`; }
      }
      if (!res.ok && reason) { res.reason = reason; fs.appendFileSync(logPath, `\n[gate] FAIL: ${reason}\n`); }
      resolve(res);
    };
    const isCmd = typeof ctx.bash === "string" && ctx.bash.toLowerCase().endsWith("cmd.exe");
    const cleanCmd = isCmd
      ? cmd.replace(/^\(\s*/, "").replace(/\s*\)$/, "").replace(/\)\s*&&\s*\(/g, " && ")
      : cmd;
    const shellArgs = isCmd ? ["/d", "/s", "/c", cleanCmd] : ["-c", cmd];
    try {
      child = spawn(ctx.bash, shellArgs, { cwd: ctx.root, env, stdio: ["ignore", fd, fd], detached: process.platform !== "win32", windowsHide: true });
    } catch (e) { finish(null, e); return; }
    running.add(child);
    const timer = setTimeout(() => { timedOut = true; killTree(child); }, timeoutSec * 1000);
    child.once("error", (e) => finish(null, e));
    child.once("exit", (code) => finish(code, null));
  });
}

async function runPool(entries, ctx, limit) {
  const out = [];
  let i = 0;
  const worker = async () => { while (i < entries.length) { const e = entries[i++]; out.push(await runStep(e, ctx)); } };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, entries.length)) }, worker));
  return out;
}

// ---------- reporting ----------
const ERRISH = /error|fail|✗|×|expected|received|cannot|not found|denied|timed out|leaks found|panic|ERR!|TS\d{4}/i;

function summaryLine(level, result, results) {
  const parts = results.map((r) => {
    if (r.skipped) return `${r.id}:${r.na ? "n/a" : "skip"}`;
    const st = r.ok ? "ok" : r.advisory ? "advisory-fail" : r.required ? "FAIL" : "warn";
    let t = r.tests ? `, ${r.tests.passed}/${r.tests.total} tests` : "";
    if (r.tests && r.tests.skipped > 0) {
      const sk = r.skips || { counted: r.tests.skipped, declared: 0, pct: r.tests.total ? Math.round((r.tests.skipped / r.tests.total) * 1000) / 10 : 0 };
      const limit = sk.limit != null ? `, limit ${sk.limit}` : "";
      t += sk.declared
        ? `, ${r.tests.skipped} skipped, ${sk.declared} declared (${sk.pct}% undeclared${limit})`
        : `, ${r.tests.skipped} skipped (${sk.pct}%${limit})`;
    }
    if (r.retried) t += `, retry ${r.retried}${r.flaky ? " flaky" : ""}`;
    if (r.files) t += `, ${r.files.length} file(s)`;
    if (r.affected) t += ", affected";
    return `${r.id}:${st}(${r.secs}s${t})`;
  });
  return `GATE ${level.toUpperCase()}: ${result.toUpperCase()}  ${parts.join(" ")}`;
}

function writeAtomic(file, text) {
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

// ---------- main ----------
export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  if (args.help) { console.log(USAGE); return 0; }
  if (args.error) { console.error(`gate: ${args.error}\n${USAGE}`); return 2; }
  const root = fs.existsSync(path.join(process.cwd(), "forge.gate.json"))
    ? process.cwd() : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  if (args.env) {
    // eval "$(node scripts/gate.mjs env)" before running DB tests by hand (e.g. in a builder worktree).
    for (const [k, v] of Object.entries({ ...testStackEnv(root), ...extraEnv(root) })) console.log(`export ${k}=${v}`);
    return 0;
  }
  const { cfg, error } = loadConfig(root);
  if (error) { console.error(`gate: ${error}`); return 2; }
  const bash = resolveBash();
  if (bash.error) { console.error(`gate: ${bash.error}`); return 2; }
  const state = readState(root);
  // 2.4.0: a red proof targets the tests-first files unless --files names them or --all asks for the whole tier.
  let auto = null; let autoNote = null;
  if (args.redProof && !args.files && !args.all) {
    const t = redProofTargets(root, state, cfg, args.level, args.only);
    // an explicit --only stays as given (its steps without filesCmd still run whole); otherwise only the matched steps run
    if (t.files) { auto = t; args.files = t.files; args.only = args.only || t.only; }
    else autoNote = `red-proof run of the whole ${args.only ? "selection" : "tier"}: ${t.reason}`;
  }
  if (args.files) {
    // Each path is interpolated into a shell command inside double quotes (filesCommand): a quote, a dollar, a
    // backtick, a backslash or a line break would end or expand the quoted string. No real test path needs them.
    const unsafe = args.files.filter((p) => UNSAFE_PATH.test(p));
    if (unsafe.length) { console.error(`gate: --files: unsafe characters in ${unsafe.map((p) => JSON.stringify(p)).join(", ")} (a path may not contain \", $, \`, \\ or a line break)\n${USAGE}`); return 2; }
    const missing = args.files.filter((p) => !fs.existsSync(path.join(root, p)));
    if (missing.length) { console.error(`gate: --files: no such file: ${missing.join(", ")} (paths are relative to the project root)\n${USAGE}`); return 2; }
  }
  const ctx = { root, level: args.level, ci: args.ci || /^(1|true)$/i.test(process.env.CI || ""), bash: bash.path, state, uptoWave: null, files: args.files, redProof: args.redProof };
  if (state.phase === "build" && typeof state.build?.wave === "number") ctx.uptoWave = state.build.wave;
  const planned = planSteps(cfg, args.level, args.only, ctx);
  if (planned.error) { console.error(`gate: ${planned.error}\n${USAGE}`); return 2; }
  const plan = planned.plan;
  // GAT-5: at quick only, the turboAffected steps run on the packages changed since the open wave's start commit.
  const aff = affectedBase(root, state, { level: args.level, ci: ctx.ci, redProof: args.redProof });
  if (aff) for (const e of plan) if (e.action === "run" && e.step.turboAffected === true && !e.files) e.affected = aff.base;
  if (!plan.some((p) => p.action !== "skip" && p.action !== "na")) {
    const why = plan.length ? ` (all skipped or not applicable: ${plan.map((p) => `${p.step.id}: ${p.reason}`).join("; ")})` : "";
    console.error(`gate: no runnable steps for level ${args.level}${why}\n${USAGE}`);
    return 2;
  }

  const tree = workingTreeHash(root);
  // Streak guard: complete local runs only. A red proof is meant to fail, a partial run proves a subset, CI reruns are
  // its own business; for the rest, a 4th run after 3 failures of the same steps must say what it tests (2.6.0: any
  // tree — an edit is a fix attempt, and Forge's rule is that the third failed attempt escalates).
  const counts = !ctx.ci && !args.only && !args.redProof;
  if (counts && !args.hypothesis) {
    const st = failStreak(readHistory(root), args.level);
    if (st.count >= STREAK_LIMIT) {
      const when = st.runs.slice(-STREAK_LIMIT).map((h) => h.startedAt || "?").join(", ");
      const ids = st.stepIds.join(",");
      console.error(`gate: refused — the last ${st.count} "${args.level}" runs failed the same way (failing: ${st.stepIds.join(", ") || "-"}) at ${when}, whether or not the tree changed. A fourth blind attempt is not the next step.\n`
        + `  Diagnose first: the failing logs in .forge/gate/logs/, the environment block of the last run (power, CPU, browser), and record the attempt (forge-state card fail <id> --hypothesis "…"); the third failed attempt escalates to the architect, then the user.\n`
        + (ids ? `  Verify a fix on the failed steps alone (fast, never checkpoint evidence): node scripts/gate.mjs ${args.level} --only ${ids}\n` : "")
        + `  Then run the complete level once, stating the one cause it tests: node scripts/gate.mjs ${args.level} --hypothesis "<the cause you fixed and why>"`);
      return 2;
    }
  }
  // Windows ARM64: Playwright's chromium is an x64 build that runs emulated (Lighthouse 86-90 where a native browser
  // scores 100). With CHROME_PATH unset, point the steps at an installed ARM64-native Chrome/Edge. Never fatal.
  ctx.stepEnv = {};
  try {
    const native = findNativeBrowser();
    if (native) { ctx.stepEnv.CHROME_PATH = native; ctx.browserNote = `browser: ${native} (native arm64; Playwright's chromium is x64)`; }
  } catch { /* diagnostics never fail the gate */ }

  ctx.logDir = path.join(root, ".forge/gate/logs");
  fs.mkdirSync(ctx.logDir, { recursive: true });
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  const startedAt = new Date().toISOString();
  const sha = headSha(root);
  const concurrency = Number.isInteger(cfg.concurrency) && cfg.concurrency > 0 ? cfg.concurrency : 2;
  const byId = new Map();
  let stop = false;
  for (let i = 0; i < plan.length;) {
    const e = plan[i];
    if (e.action !== "run" || stop) {
      const s = e.step;
      if (e.action === "fail") {
        fs.writeFileSync(path.join(ctx.logDir, `${s.id}.log`), `[gate] FAIL: ${e.reason}\n`);
        byId.set(s.id, { id: s.id, ok: false, required: isRequired(s), secs: 0, timedOut: false, reason: e.reason });
        if (isRequired(s) && cfg.failFast) stop = true;
      } else {
        // `skipped` keeps the reason for every reader of last.json; `na: true` marks a step that cannot apply (2.4.0).
        byId.set(s.id, { id: s.id, ok: false, required: isRequired(s), secs: 0, timedOut: false, skipped: stop && e.action === "run" ? "not run (failFast)" : e.reason,
          ...(e.action === "na" && !stop ? { na: true } : {}) });
      }
      i++;
      continue;
    }
    const group = [e];
    if (e.step.parallel) while (i + group.length < plan.length && plan[i + group.length].action === "run" && plan[i + group.length].step.parallel) group.push(plan[i + group.length]);
    const results = group.length > 1 ? await runPool(group, ctx, concurrency) : [await runStep(e, ctx)];
    for (const r of results) byId.set(r.id, r);
    if (cfg.failFast && results.some((r) => !r.ok && r.required)) stop = true;
    i += group.length;
  }
  const steps = plan.map((p) => byId.get(p.step.id));
  for (const p of plan) {
    if (p.step.advisory !== true) continue;
    const r = byId.get(p.step.id);
    r.advisory = true; // reported with its own result, never required: not a gate failure, not a skipped required step, not a streak
    r.advisoryResult = r.skipped ? (r.na ? "n/a" : "skipped") : r.ok ? "pass" : "fail";
  }
  const failed = steps.filter((r) => !r.ok && r.required && !r.skipped);
  const affectedSteps = steps.filter((r) => r.affected === true).map((r) => r.id);
  const summary = {
    schema: 2, level: args.level, result: failed.length ? "fail" : "pass",
    startedAt, finishedAt: new Date().toISOString(), sha, tree,
    platform: process.platform, ci: ctx.ci, steps,
    ...(args.only ? { only: args.only } : {}),
    ...(args.files ? { files: args.files } : {}),
    ...(args.redProof ? { redProof: true } : {}),
    ...(auto ? { redProofAuto: true } : {}),
    ...(args.hypothesis ? { hypothesis: args.hypothesis } : {}),
    // an affected-only run is a quick run (checkpoints need full or release, which never run affected); the record says so
    ...(aff && affectedSteps.length ? { affected: { base: aff.base, wave: aff.wave, steps: affectedSteps } } : {}),
  };
  const acStep = steps.find((r) => r.id === "ac-trace" && !r.skipped);
  if (acStep) {
    try {
      const a = JSON.parse(fs.readFileSync(path.join(root, ".forge/gate/ac-trace.json"), "utf8"));
      summary.acTrace = { ok: !!a.ok, required: a.required ?? 0, passed: a.passed ?? 0, missing: a.missing || [], notPassed: a.notPassed || [], malformed: a.malformed || [] };
    } catch { /* ac-trace did not write its summary; the step result already says why */ }
  }
  // A partial run (--only) proves only its steps: it must never stand in for a complete tier at the
  // checkpoints (wave commit, cr close, release check) or the Stop hook, so it leaves last.json alone.
  writeAtomic(path.join(root, ".forge/gate", args.only ? "last-partial.json" : "last.json"), JSON.stringify(summary, null, 2));
  fs.appendFileSync(path.join(root, ".forge/gate/history.jsonl"), JSON.stringify(summary) + "\n");

  const tailN = Number.isInteger(cfg.tailLines) && cfg.tailLines > 0 ? cfg.tailLines : 40;
  const lines = [summaryLine(args.level, summary.result, steps)];
  for (const f of steps.filter((r) => !r.ok && !r.skipped && !r.advisory)) {
    const rel = `.forge/gate/logs/${f.id}.log`;
    let log = [];
    try { log = fs.readFileSync(path.join(root, rel), "utf8").split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("[gate] FAIL:")); } catch { /* no log */ }
    const errs = log.filter((l) => ERRISH.test(l));
    const tail = (errs.length ? errs : log).slice(-tailN);
    lines.push("", `-- ${f.id} ${f.required ? "FAIL" : "WARN (optional)"}${f.reason ? `: ${f.reason}` : ""} -- log: ${rel}`);
    if (f.skips?.over) {
      // the sample is also at the end of the log; print it here so it shows even when the tail is error lines only
      const more = f.skips.counted - f.skips.sample.length;
      lines.push(...f.skips.sample.map((t) => `  skipped: ${t}`));
      if (more > 0) lines.push(`  … and ${more} more skipped`);
      lines.push("  (env-gated tests another step runs for real: declare them with expectSkipped; a bigger budget needs the user's words)");
      lines.push(...tail.filter((l) => !/^\s+(skipped: |… and \d+ more$)/.test(l) && !l.startsWith("[gate] skipped tests over budget")));
    } else lines.push(...tail);
  }
  const skipped = steps.filter((r) => r.skipped && !r.na);
  const notApplicable = steps.filter((r) => r.skipped && r.na);
  if (skipped.length) lines.push("", `skipped: ${skipped.map((r) => `${r.id} (${r.skipped})`).join("; ")}`);
  if (notApplicable.length) lines.push("", `not applicable: ${notApplicable.map((r) => `${r.id} (${r.skipped})`).join("; ")}`);
  const advisoryFails = steps.filter((r) => r.advisory && r.advisoryResult === "fail");
  if (advisoryFails.length) lines.push("", ...advisoryFails.map((r) => `advisory: ${r.id} failed${r.reason ? ` (${r.reason})` : ""} — reported only, it does not fail the gate; log: .forge/gate/logs/${r.id}.log`));
  if (summary.affected) lines.push("", `affected-only quick run: ${summary.affected.steps.join(", ")} ran with turbo --affected against wave ${aff.wave}'s start ${aff.base.slice(0, 7)} (TURBO_SCM_BASE; uncommitted changes count) — fast feedback, never checkpoint evidence; full and release always run every package.`);
  if (auto) lines.push("", `red-proof targets (automatic): ${auto.files.length} tests-first file(s) changed since "wave start", in ${auto.only.join(", ")}${auto.above.length ? ` — NOT run at level ${args.level}: ${auto.above.join(", ")} (use "full")` : ""}; --all runs the whole suite.`);
  if (autoNote) lines.push("", autoNote);
  if (args.only) lines.push("", `partial run (--only ${args.only.join(",")}${args.files ? `, --files ${args.files.length}` : ""}): recorded in .forge/gate/last-partial.json, not last.json — checkpoints need a complete "node scripts/gate.mjs ${args.level}" run.${args.files ? " A targeted run proves the tests-first set only when every tests-first file is in it." : ""}`);
  if (args.redProof) lines.push(`red-proof run: ${summary.result === "fail" ? "red as expected — now \"forge-state wave tests <n>\" reads it" : "PASSED — the tests-first set is not red; the test-engineer must look at it before builders start"}.`);
  const flakySteps = steps.filter((r) => r.flaky);
  if (flakySteps.length) lines.push(`flaky (passed on retry): ${flakySteps.map((r) => `${r.id} (${r.retried} retr${r.retried === 1 ? "y" : "ies"})`).join(", ")} — recorded in history.`);
  // printed with the summary (not before the run): the first line of the output stays the GATE summary line
  if (ctx.browserNote) lines.push(ctx.browserNote);
  if (failed.some((r) => ENV_SENSITIVE.test(r.id))) {
    try { lines.push("", "environment:", ...environmentLines({ env: { ...process.env, ...ctx.stepEnv } })); } catch { /* diagnostics never fail the gate */ }
  }
  // GAT-1: a failed complete full/release run says how to verify the fix on the failed steps alone
  if (failed.length && args.level !== "quick" && !args.only && !args.redProof) lines.push("", ...rerunHint(args.level, steps, cfg.steps));
  if (failed.length && counts) {
    const st = failStreak(readHistory(root), args.level);
    if (st.count >= STREAK_LIMIT) {
      lines.push("", `ESCALATE: ${st.stepIds.join(", ") || "the gate"} failed ${st.count} times in a row with the same failure — diagnose before another run (environment block above; forge-state card fail … --hypothesis "…"). The next "${args.level}" run needs --hypothesis "<text>", whether or not the tree changed.`);
    }
  }
  console.log(lines.join("\n"));
  return failed.length ? 1 : 0;
}

const isMain = (() => {
  try {
    const self = fileURLToPath(import.meta.url);
    const arg = process.argv[1] ? path.resolve(process.argv[1]) : "";
    return process.platform === "win32" ? self.toLowerCase() === arg.toLowerCase() : self === arg;
  } catch { return false; }
})();
if (isMain) main().then((code) => { process.exitCode = code; }, (e) => { console.error(`gate: internal error: ${e.stack || e}`); process.exitCode = 2; });
