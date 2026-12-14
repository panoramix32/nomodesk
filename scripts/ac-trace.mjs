#!/usr/bin/env node
// Acceptance-criteria traceability. An AC from .forge/spec/ACCEPTANCE.md counts as covered only when a
// test whose full title (incl. describe/suite parents) contains its ID has PASSED in a runner report
// (**/.forge-report/*.json|*.xml: vitest/jest JSON, Playwright JSON, JUnit XML). Skipped, todo, fixme
// and failing tests never count; neither do IDs in comments or file contents.
//
// Usage: node scripts/ac-trace.mjs [--upto-wave N]
//   --upto-wave N  only ACs whose Wave column is <= N are required (gate.mjs passes it during build).
// Writes .forge/gate/ac-trace.json {ok, required, passed, missing, notPassed, malformed}.
// Exit 0 = ok, 1 = not ok, 2 = usage.
//
// Standalone: Node >= 22 built-ins only. Copied into projects by Forge; do not import plugin code.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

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

export const AC_ID = /\bAC-[A-Z0-9]+-\d+\b/g;
const AC_STRICT = /^AC-[A-Z0-9]+-\d+$/;
const DEFERRED = new Set(["later", "v2", "deferred", "wont", "won't", "out", "nice"]);

const splitRow = (line) => {
  let t = line.trim();
  if (t.startsWith("|")) t = t.slice(1);
  if (t.endsWith("|") && !t.endsWith("\\|")) t = t.slice(0, -1);
  return t.replace(/\\\|/g, "\u0000").split("|").map((c) => c.replace(/\u0000/g, "|").trim());
};
const stripMd = (s) => s.replace(/[*_`~]/g, "").trim();
const isSeparator = (line) => /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(line) && line.includes("-");

export function isDeferred(priority) {
  const m = /^[a-z0-9']+/.exec(stripMd(String(priority || "")).toLowerCase().replace(/’/g, "'"));
  return !!m && DEFERRED.has(m[0]);
}

/**
 * Parse ACCEPTANCE.md tables. Returns { rows: [{id, platform, wave, priority, test, line}], malformed: [], hasWave }.
 * Header row must contain an "ID" column; Platform/Wave/Priority/Test are optional, extra columns ignored.
 */
export function parseAcceptance(md) {
  const lines = md.split(/\r?\n/);
  const rows = [];
  const malformed = [];
  const seen = new Set();
  let hasWave = false;
  for (let i = 0; i < lines.length - 1; i++) {
    if (!lines[i].trim().startsWith("|") || !isSeparator(lines[i + 1])) continue;
    const header = splitRow(lines[i]).map((h) => stripMd(h).toLowerCase());
    const col = (name) => header.indexOf(name);
    const idCol = col("id");
    if (idCol < 0) continue;
    const c = { platform: col("platform"), wave: col("wave"), priority: col("priority"), test: col("test") };
    if (c.wave >= 0) hasWave = true;
    let j = i + 2;
    for (; j < lines.length && lines[j].trim().startsWith("|"); j++) {
      const cells = splitRow(lines[j]);
      const raw = stripMd(cells[idCol] ?? "");
      if (!raw) continue;
      const lineNo = j + 1;
      if (!AC_STRICT.test(raw)) { malformed.push(`${raw} (line ${lineNo})`); continue; }
      if (seen.has(raw)) { malformed.push(`${raw} (line ${lineNo}: duplicate)`); continue; }
      seen.add(raw);
      const get = (k) => (c[k] >= 0 ? stripMd(cells[c[k]] ?? "") : "");
      const waveText = get("wave");
      const wave = /^\d+$/.test(waveText) ? Number(waveText) : null;
      rows.push({ id: raw, platform: get("platform"), wave, priority: get("priority"), test: get("test"), line: lineNo });
    }
    i = j - 1;
  }
  return { rows, malformed, hasWave };
}

/** Required ACs: not deferred by priority and (with uptoWave + a Wave column) wave <= uptoWave. Rows without a wave stay required. */
export function requiredRows(parsed, uptoWave = null) {
  return parsed.rows.filter((r) => !isDeferred(r.priority) && (uptoWave == null || r.wave == null || r.wave <= uptoWave));
}

const RANK = { passed: 4, failed: 3, skipped: 2, todo: 1 };

/** Evaluate coverage of ids against parsed reports' tests. */
export function evaluate(ids, tests) {
  const best = new Map();
  const res = ids.map((id) => ({ id, re: new RegExp(`(^|[^A-Za-z0-9_-])${id}(?![0-9A-Za-z_])`) }));
  for (const t of tests) {
    for (const { id, re } of res) {
      if (!re.test(t.title)) continue;
      const prev = best.get(id);
      if (!prev || RANK[t.status] > RANK[prev]) best.set(id, t.status);
    }
  }
  const missing = [];
  const notPassed = [];
  let passed = 0;
  for (const id of ids) {
    const st = best.get(id);
    if (st === "passed") passed++;
    else if (!st) missing.push(id);
    else notPassed.push({ id, status: st });
  }
  return { passed, missing, notPassed };
}

function readState(root) {
  for (const f of [".forge/state.json", ".forge/state.snapshot.json"]) {
    try { return JSON.parse(fs.readFileSync(path.join(root, f), "utf8")) || {}; } catch { /* next */ }
  }
  return {};
}

const short = (list, n = 25) => (list.length > n ? `${list.slice(0, n).join(", ")} … +${list.length - n} more` : list.join(", "));

export function run(root, { uptoWave = null } = {}) {
  const out = [];
  const outFile = path.join(root, ".forge/gate/ac-trace.json");
  const write = (o) => { fs.mkdirSync(path.dirname(outFile), { recursive: true }); fs.writeFileSync(outFile, JSON.stringify(o, null, 2)); };
  const accPath = path.join(root, ".forge/spec/ACCEPTANCE.md");
  const state = readState(root);
  const specApproved = state?.gates?.spec === "approved";
  if (!fs.existsSync(accPath)) {
    const ok = !specApproved;
    const note = ok ? "no .forge/spec/ACCEPTANCE.md yet (spec not approved) — nothing to trace" : ".forge/spec/ACCEPTANCE.md is missing but the spec gate is approved";
    write({ ok, required: 0, passed: 0, missing: [], notPassed: [], malformed: [], note });
    out.push(`ac-trace: ${ok ? "skipped" : "FAIL"} — ${note}`);
    return { code: ok ? 0 : 1, out };
  }
  const parsed = parseAcceptance(fs.readFileSync(accPath, "utf8"));
  const req = requiredRows(parsed, uptoWave);
  const ids = req.map((r) => r.id);

  const files = findReportFiles(root);
  const tests = [];
  const unreadable = [];
  for (const f of files) {
    try { tests.push(...parseReportFile(f).tests); } catch (e) { unreadable.push(`${path.relative(root, f).replace(/\\/g, "/")} (${e.message})`); }
  }
  const ev = evaluate(ids, tests);
  const noRows = parsed.rows.length === 0 && specApproved;
  const ok = ev.missing.length === 0 && ev.notPassed.length === 0 && parsed.malformed.length === 0 && unreadable.length === 0 && !noRows;
  const result = { ok, required: ids.length, passed: ev.passed, missing: ev.missing, notPassed: ev.notPassed, malformed: parsed.malformed };
  if (uptoWave != null) result.uptoWave = uptoWave;
  if (unreadable.length) result.unreadable = unreadable;
  write(result);

  const deferred = parsed.rows.filter((r) => isDeferred(r.priority)).length;
  const later = uptoWave != null ? parsed.rows.filter((r) => !isDeferred(r.priority) && r.wave != null && r.wave > uptoWave).length : 0;
  const scope = [uptoWave != null ? (parsed.hasWave ? `wave <= ${uptoWave}` : `--upto-wave ${uptoWave} ignored: no Wave column`) : null,
    later ? `${later} in later waves` : null, deferred ? `${deferred} deferred` : null].filter(Boolean).join("; ");
  out.push(`ac-trace: ${ok ? "OK" : "FAIL"} — ${ev.passed}/${ids.length} required ACs have a passing test${scope ? ` (${scope})` : ""}; ${tests.length} tests in ${files.length} report(s)`);
  if (noRows) out.push("no AC rows found in ACCEPTANCE.md (need a table with an ID column) but the spec gate is approved");
  if (ev.missing.length) out.push(`missing (no test title contains the ID): ${short(ev.missing)}`);
  if (ev.notPassed.length) out.push(`not passed: ${short(ev.notPassed.map((n) => `${n.id} (${n.status})`))}`);
  if (parsed.malformed.length) out.push(`malformed IDs (format AC-<AREA>-<n>, uppercase): ${short(parsed.malformed, 10)}`);
  if (unreadable.length) out.push(`unreadable reports: ${short(unreadable, 5)}`);
  if (!files.length && ids.length) out.push("no runner reports found — tests must write <pkg>/.forge-report/<kind>.json (run the test steps first)");
  return { code: ok ? 0 : 1, out };
}

export function parseCli(argv) {
  let uptoWave = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--upto-wave" || a.startsWith("--upto-wave=")) {
      const v = a.includes("=") ? a.split("=")[1] : argv[++i];
      if (!/^\d+$/.test(v || "")) return { error: "--upto-wave needs a non-negative integer" };
      uptoWave = Number(v);
    } else return { error: `unknown argument: ${a}` };
  }
  return { uptoWave };
}

const isMain = (() => {
  try {
    const self = fileURLToPath(import.meta.url);
    const arg = process.argv[1] ? path.resolve(process.argv[1]) : "";
    return process.platform === "win32" ? self.toLowerCase() === arg.toLowerCase() : self === arg;
  } catch { return false; }
})();
if (isMain) {
  const cli = parseCli(process.argv.slice(2));
  if (cli.error) { console.error(`ac-trace: ${cli.error}\nusage: node scripts/ac-trace.mjs [--upto-wave N]`); process.exit(2); }
  const root = fs.existsSync(path.join(process.cwd(), ".forge")) || fs.existsSync(path.join(process.cwd(), "forge.gate.json"))
    ? process.cwd() : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const { code, out } = run(root, cli);
  console.log(out.slice(0, 20).join("\n"));
  process.exitCode = code;
}
