#!/usr/bin/env node
// Skip/focus policy check (contract C6, shared with the Forge guard hook). Fails when a test file
// contains an unconditional .only/.skip/.todo/.fixme, xit/xtest/xdescribe or fit/fdescribe, unless the
// file is quarantined in .forge/quarantine.json with an owner and an unexpired date.
// Conditional forms whose first argument is not a string literal stay allowed, e.g.
//   test.skip(!process.env.E2E_REAL, "needs real backend")
//
// Usage: node scripts/no-skip.mjs     Exit 0 = clean, 1 = violations or malformed quarantine file.
// Standalone: Node >= 22 built-ins only. Copied into projects by Forge; do not import plugin code.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const SKIP_PATTERNS = [
  /\b(?:it|test|describe|context|suite)\.(?:only|skip|todo|fixme)\s*\(\s*['"`]/,
  /\b(?:it|test)\.(?:skip|fixme)\s*\(\s*\)/,
  /\bx(?:it|test|describe)\s*\(/,
  /\bf(?:it|describe)\s*\(/,
];

/** Test file per C6 (repo-relative path, either separator). */
export function isTestFile(file) {
  const p = String(file).replace(/\\/g, "/");
  if (/(^|\/)node_modules\//.test(p)) return false;
  return /\.(test|spec)\.[cm]?[jt]sx?$/.test(p) || /(^|\/)e2e\/.*\.[cm]?[jt]sx?$/.test(p) || /(^|\/)\.maestro\//.test(p);
}

/** Index where a `//` line comment starts (outside string literals), or -1. */
export function commentStart(line) {
  let q = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === "\\") { i++; continue; }
      if (ch === q) q = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") q = ch;
    else if (ch === "/" && line[i + 1] === "/") return i;
  }
  return -1;
}

/** Violations in one source text → [{line, match}]. Matches inside `//` comments are ignored. */
export function scanSource(text) {
  const found = [];
  text.split(/\r?\n/).forEach((line, idx) => {
    const cut = commentStart(line);
    const code = cut >= 0 ? line.slice(0, cut) : line;
    for (const re of SKIP_PATTERNS) {
      const m = re.exec(code);
      if (m) { found.push({ line: idx + 1, match: m[0].trim() }); break; }
    }
  });
  return found;
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Read .forge/quarantine.json → { entries } or { error }. Missing file → no entries. */
export function loadQuarantine(root) {
  const f = path.join(root, ".forge/quarantine.json");
  if (!fs.existsSync(f)) return { entries: [] };
  let j;
  try { j = JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { return { error: `.forge/quarantine.json is not valid JSON: ${e.message}` }; }
  if (!Array.isArray(j)) return { error: ".forge/quarantine.json must be an array of {file, owner, until, reason}" };
  for (const [i, e] of j.entries()) {
    const bad = (why) => ({ error: `.forge/quarantine.json[${i}]: ${why}` });
    if (!e || typeof e !== "object") return bad("must be an object");
    if (typeof e.file !== "string" || !e.file.trim()) return bad("file (repo-relative path) is required");
    if (typeof e.owner !== "string" || !e.owner.trim()) return bad("owner is required");
    if (typeof e.reason !== "string" || !e.reason.trim()) return bad("reason is required");
    if (typeof e.until !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(e.until) || Number.isNaN(Date.parse(`${e.until}T00:00:00Z`))) return bad("until must be a YYYY-MM-DD date");
  }
  return { entries: j.map((e) => ({ ...e, file: e.file.replace(/\\/g, "/").replace(/^\.\//, "") })) };
}

function listFiles(root) {
  const r = spawnSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8", windowsHide: true, maxBuffer: 256 * 1024 * 1024 });
  if (r.status === 0) return [...new Set(r.stdout.split("\0").filter(Boolean))];
  const out = [];
  const skip = new Set(["node_modules", ".git", ".next", "dist", ".turbo", ".forge", ".claude", ".expo"]);
  const walk = (dir, rel) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (skip.has(e.name)) continue;
      const r2 = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(dir, e.name), r2);
      else if (e.isFile()) out.push(r2);
    }
  };
  walk(root, "");
  return out;
}

/** Scan the project. Returns { code, out: [lines], violations: [{file, line, match}] }. */
export function run(root, { now = today() } = {}) {
  const q = loadQuarantine(root);
  if (q.error) return { code: 1, out: [`no-skip: ERROR ${q.error}`], violations: [] };
  const violations = [];
  const active = new Set();
  for (const e of q.entries) {
    if (e.until < now) violations.push({ file: e.file, line: 0, match: `quarantine expired ${e.until} (owner ${e.owner}) — fix the test or renew with a new date` });
    else active.add(e.file);
  }
  const files = listFiles(root).map((f) => f.replace(/\\/g, "/")).filter(isTestFile);
  let scanned = 0;
  for (const f of files) {
    let text;
    try { text = fs.readFileSync(path.join(root, f), "utf8"); } catch { continue; } // deleted but still in the index
    scanned++;
    if (active.has(f)) continue;
    for (const v of scanSource(text)) violations.push({ file: f, ...v });
  }
  if (!violations.length) return { code: 0, out: [`no-skip: OK — ${scanned} test files, no unconditional skip/only/todo/fixme`], violations };
  const out = [`no-skip: FAIL — ${violations.length} violation(s). Remove the skip/focus, or quarantine the file in .forge/quarantine.json with owner + until (via a CR).`];
  for (const v of violations.slice(0, 30)) out.push(`${v.file}:${v.line}: ${v.match}`);
  if (violations.length > 30) out.push(`… ${violations.length - 30} more`);
  return { code: 1, out, violations };
}

const isMain = (() => {
  try {
    const self = fileURLToPath(import.meta.url);
    const arg = process.argv[1] ? path.resolve(process.argv[1]) : "";
    return process.platform === "win32" ? self.toLowerCase() === arg.toLowerCase() : self === arg;
  } catch { return false; }
})();
if (isMain) {
  const { code, out } = run(process.cwd());
  console.log(out.join("\n"));
  process.exitCode = code;
}
