#!/usr/bin/env node
// Forge quality gate. Runs the steps in forge.gate.json, stores full logs on disk and prints ONLY a
// compact summary + the error lines of failing steps, so agents spend tokens on fixes, not log noise.
//
// Usage: node scripts/gate.mjs <quick|full|release> [--ci] [--only id1,id2] [--files a,b] [--red-proof]
//        node scripts/gate.mjs env
//   Flags may appear anywhere. Exit 0 = pass, 1 = fail, 2 = usage/config error (no last.json written).
//   --only is a partial run: recorded in .forge/gate/last-partial.json + history, never in last.json.
//   --files a,b (with --only): a targeted run — steps that declare `filesCmd` run only the listed test files
//     (grouped per package, `{pkg}` and `{files}` expanded; `filesMatch` picks the files of each step); the summary
//     records `files` and each step's `files`. The tests-first red proof accepts such a run when every tests-first
//     file is in it; checkpoints never do.
//   --red-proof tags the run (`redProof: true`): the tests-first set is expected to end red. "wave tests" prefers it;
//     the retro reports those runs apart from real failures.
//   Every step gets FORGE_TEST_NAME, FORGE_TEST_DB_PORT and TEST_DATABASE_URL (this checkout's own test stack),
//   FORGE_TEST_WORKERS / FORGE_TEST_SCHEMA_PREFIX (one Postgres schema per vitest worker, see stack-api) and, inside a
//   linked worktree, TURBO_CACHE_DIR pointing at the main checkout's cache; "env" prints them as export lines.
//
// Step fields (forge.gate.json "steps"):
//   id, level (quick|full|release), cmd (run with bash -c from the project root),
//   required (default true), timeoutSec (default 600), when (path or [paths] that must exist),
//   platform (web|mobile|api: if the project targets it and `when` is missing the step FAILS),
//   requires ([commands] that must be on PATH, else skipped / failed when required),
//   reports (unit|integration|e2e|mobile: runner reports in **/.forge-report/<kind>.{json,xml}),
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
//   retryBackoffSec (default 5; doubled per attempt).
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
export const USAGE = "usage: node scripts/gate.mjs <quick|full|release> [--ci] [--only id1,id2] [--files a,b] [--red-proof] | node scripts/gate.mjs env";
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
  const port = env.FORGE_TEST_DB_PORT || String(56000 + (parseInt(h.slice(10, 18), 16) % 4000));
  return { FORGE_TEST_NAME: name, FORGE_TEST_DB_PORT: port, TEST_DATABASE_URL: env.TEST_DATABASE_URL || `postgres://app:app@127.0.0.1:${port}/app_test` };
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
  const r = { level: null, ci: false, only: null, files: null, redProof: false, help: false, error: null, env: false };
  if (argv[0] === "env") { if (argv.length > 1) r.error = "env takes no arguments"; r.env = true; return r; }
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--ci") r.ci = true;
    else if (a === "--red-proof") r.redProof = true;
    else if (a === "-h" || a === "--help") r.help = true;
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
    if (s.reports != null && !/^[\w-]+$/.test(s.reports)) return { error: `${where}: reports must be a report kind such as unit|integration|e2e|mobile` };
    if (s.failIfLogMatches != null) { try { new RegExp(s.failIfLogMatches); } catch { return { error: `${where}: failIfLogMatches is not a valid regex` }; } }
    for (const k of ["filesMatch", "retryOn"]) if (s[k] != null) { if (typeof s[k] !== "string") return { error: `${where}: ${k} must be a regex string` }; try { new RegExp(s[k]); } catch { return { error: `${where}: ${k} is not a valid regex` }; } }
    if (s.filesCmd != null && (typeof s.filesCmd !== "string" || !s.filesCmd.trim())) return { error: `${where}: filesCmd must be a non-empty command template` };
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

/** Decide per selected step: run, skip (with reason) or fail before running (platform-required file missing). */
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
      } else plan.push({ step: s, action: "skip", reason: `${missing} not found` });
      continue;
    }
    const reqs = Array.isArray(s.requires) ? s.requires : s.requires ? [s.requires] : [];
    const exists = ctx.commandExists || commandExists.bind(null, ctx.bash);
    const absent = reqs.filter((c) => !exists(c));
    if (absent.length) {
      const reason = `${absent.join(", ")} not installed`;
      plan.push({ step: s, action: s.required !== false ? "fail" : "skip", reason });
      continue;
    }
    const any = Array.isArray(s.requiresAny) ? s.requiresAny : [];
    if (any.length && !any.some((c) => exists(c))) {
      plan.push({ step: s, action: s.required !== false ? "fail" : "skip", reason: `none of ${any.join(", ")} is installed` });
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

async function runStep(entry, ctx) {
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
  const env = { ...process.env, ...testStackEnv(ctx.root), ...extraEnv(ctx.root), FORCE_COLOR: "0", FORGE_GATE_LEVEL: ctx.level };
  if (ctx.ci) env.CI = "true";
  if (ctx.redProof) env.FORGE_RED_PROOF = "1";
  const t0 = Date.now();
  return new Promise((resolve) => {
    const fd = fs.openSync(logPath, attempt > 1 ? "a" : "w");
    if (attempt > 1) fs.writeSync(fd, `[gate] attempt ${attempt}\n`);
    if (entry.files) fs.writeSync(fd, `[gate] targeted run (--files): ${entry.files.join(" ")}\n[gate] ${cmd}\n`);
    let child;
    let timedOut = false;
    const finish = (code, spawnError) => {
      clearTimeout(timer);
      running.delete(child);
      if (child && process.platform !== "win32") killTree(child); // sweep leftovers in the group
      try { fs.closeSync(fd); } catch { /* ignore */ }
      if (spawnError) fs.appendFileSync(logPath, `\n[gate] failed to start: ${spawnError.message}\n`);
      const res = { id: s.id, ok: code === 0 && !timedOut && !spawnError, required: s.required !== false, secs: Math.round((Date.now() - t0) / 1000), timedOut, ...(entry.files ? { files: entry.files } : {}) };
      let reason = timedOut ? `timed out after ${timeoutSec}s` : spawnError ? `could not start: ${spawnError.message}` : code !== 0 ? `exit ${code}` : null;
      if (s.reports) {
        const files = findReportFiles(ctx.root, s.reports);
        const parsed = [];
        const bad = [];
        for (const f of files) {
          try { parsed.push(parseReportFile(f)); } catch (e) { bad.push(`${path.relative(ctx.root, f).replace(/\\/g, "/")}: ${e.message}`); }
        }
        res.tests = summarizeTests(parsed);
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
        const text = fs.readFileSync(logPath, "utf8");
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
    if (r.skipped) return `${r.id}:skip`;
    const st = r.ok ? "ok" : r.required ? "FAIL" : "warn";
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
  if (args.files) {
    // Each path is interpolated into a shell command inside double quotes (filesCommand): a quote, a dollar, a
    // backtick, a backslash or a line break would end or expand the quoted string. No real test path needs them.
    const unsafe = args.files.filter((p) => /["$`\\\r\n]|[\x00-\x1f]/.test(p));
    if (unsafe.length) { console.error(`gate: --files: unsafe characters in ${unsafe.map((p) => JSON.stringify(p)).join(", ")} (a path may not contain \", $, \`, \\ or a line break)\n${USAGE}`); return 2; }
    const missing = args.files.filter((p) => !fs.existsSync(path.join(root, p)));
    if (missing.length) { console.error(`gate: --files: no such file: ${missing.join(", ")} (paths are relative to the project root)\n${USAGE}`); return 2; }
  }
  const ctx = { root, level: args.level, ci: args.ci || /^(1|true)$/i.test(process.env.CI || ""), bash: bash.path, state, uptoWave: null, files: args.files, redProof: args.redProof };
  if (state.phase === "build" && typeof state.build?.wave === "number") ctx.uptoWave = state.build.wave;
  const planned = planSteps(cfg, args.level, args.only, ctx);
  if (planned.error) { console.error(`gate: ${planned.error}\n${USAGE}`); return 2; }
  const plan = planned.plan;
  if (!plan.some((p) => p.action !== "skip")) {
    const why = plan.length ? ` (all skipped: ${plan.map((p) => `${p.step.id}: ${p.reason}`).join("; ")})` : "";
    console.error(`gate: no runnable steps for level ${args.level}${why}\n${USAGE}`);
    return 2;
  }

  ctx.logDir = path.join(root, ".forge/gate/logs");
  fs.mkdirSync(ctx.logDir, { recursive: true });
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  const startedAt = new Date().toISOString();
  const sha = headSha(root);
  const tree = workingTreeHash(root);
  const concurrency = Number.isInteger(cfg.concurrency) && cfg.concurrency > 0 ? cfg.concurrency : 2;
  const byId = new Map();
  let stop = false;
  for (let i = 0; i < plan.length;) {
    const e = plan[i];
    if (e.action !== "run" || stop) {
      const s = e.step;
      if (e.action === "fail") {
        fs.writeFileSync(path.join(ctx.logDir, `${s.id}.log`), `[gate] FAIL: ${e.reason}\n`);
        byId.set(s.id, { id: s.id, ok: false, required: s.required !== false, secs: 0, timedOut: false, reason: e.reason });
        if (s.required !== false && cfg.failFast) stop = true;
      } else {
        byId.set(s.id, { id: s.id, ok: false, required: s.required !== false, secs: 0, timedOut: false, skipped: stop && e.action === "run" ? "not run (failFast)" : e.reason });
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
  const failed = steps.filter((r) => !r.ok && r.required && !r.skipped);
  const summary = {
    schema: 2, level: args.level, result: failed.length ? "fail" : "pass",
    startedAt, finishedAt: new Date().toISOString(), sha, tree,
    platform: process.platform, ci: ctx.ci, steps,
    ...(args.only ? { only: args.only } : {}),
    ...(args.files ? { files: args.files } : {}),
    ...(args.redProof ? { redProof: true } : {}),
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
  for (const f of steps.filter((r) => !r.ok && !r.skipped)) {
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
  const skipped = steps.filter((r) => r.skipped);
  if (skipped.length) lines.push("", `skipped: ${skipped.map((r) => `${r.id} (${r.skipped})`).join("; ")}`);
  if (args.only) lines.push("", `partial run (--only ${args.only.join(",")}${args.files ? `, --files ${args.files.length}` : ""}): recorded in .forge/gate/last-partial.json, not last.json — checkpoints need a complete "node scripts/gate.mjs ${args.level}" run.${args.files ? " A targeted run proves the tests-first set only when every tests-first file is in it." : ""}`);
  if (args.redProof) lines.push(`red-proof run: ${summary.result === "fail" ? "red as expected — now \"forge-state wave tests <n>\" reads it" : "PASSED — the tests-first set is not red; the test-engineer must look at it before builders start"}.`);
  const flakySteps = steps.filter((r) => r.flaky);
  if (flakySteps.length) lines.push(`flaky (passed on retry): ${flakySteps.map((r) => `${r.id} (${r.retried} retr${r.retried === 1 ? "y" : "ies"})`).join(", ")} — recorded in history.`);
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
