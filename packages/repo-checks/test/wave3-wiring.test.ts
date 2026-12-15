// Wave 3 acceptance tests of the repository: one source of problem codes, the production wiring (environment, storage,
// Caddy, smoke script), Node 24 and the operations documents. Files are read as text from the checkout, found from this
// package by walking up to pnpm-workspace.yaml, so a worktree checks its own copy.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { findRepoRoot, readJson, readText } from "../src/repo.js";

const root = findRepoRoot();
const rel = (file: string) => path.relative(root, file).split(path.sep).join("/");

// --- Reading TypeScript sources ---------------------------------------------------------------------------------------

const NOT_SOURCE_DIRS = new Set(["node_modules", "dist", "test", "tests", "__tests__", "__mocks__", ".forge-report"]);

function sourcesUnder(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (NOT_SOURCE_DIRS.has(entry)) continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) found.push(...sourcesUnder(full));
    else if (/\.ts$/.test(entry) && !/\.(test|spec)\.ts$/.test(entry) && !entry.endsWith(".d.ts")) found.push(full);
  }
  return found.sort();
}

/** The source with comments and the insides of strings blanked, and the string literals it held (a small scanner, no regexp literals with quotes in this codebase's sources are expected). */
function scanSource(source: string): { code: string; strings: string[] } {
  let code = "";
  const strings: string[] = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i] as string;
    const next = source[i + 1];
    if (ch === "/" && next === "/") {
      while (i < source.length && source[i] !== "\n") i += 1;
    } else if (ch === "/" && next === "*") {
      const end = source.indexOf("*/", i + 2);
      i = end === -1 ? source.length : end + 2;
    } else if (ch === '"' || ch === "'" || ch === "`") {
      let j = i + 1;
      let text = "";
      while (j < source.length && source[j] !== ch) {
        if (source[j] === "\\") {
          text += source[j + 1] ?? "";
          j += 2;
        } else {
          text += source[j];
          j += 1;
        }
      }
      strings.push(text);
      code += `${ch}${ch}`;
      i = j + 1;
    } else {
      code += ch;
      i += 1;
    }
  }
  return { code, strings };
}

const MOVED_CODES = [
  "chain.step-unknown", "chain.step-duplicate", "chain.step-done", "person.unknown", "person.not-user", "matter.lead-required",
  "category.archived", "template.archived", "template.category-mismatch", "event.step-other-matter", "event.quick-conflict", "upload.conflict",
];
const OLD_CONSTANTS = ["EVENT_PROBLEMS", "STEP_PROBLEMS", "MATTER_PROBLEMS", "UPLOAD_CONFLICT"];

describe("AC-CONTRACT-6: one source of problem codes and of legal dates", () => {
  it("AC-CONTRACT-6: no source of the API declares the module problem constants or anchoredDue, no module holds a string literal equal to one of the 12 moved codes, and search/repo.ts exports no nextSteps", () => {
    const files = sourcesUnder(path.join(root, "apps/api/src"));
    expect(files.length, "there are sources to scan").toBeGreaterThan(20);
    const declaring: string[] = [];
    const literals: string[] = [];
    const anchored: string[] = [];
    for (const file of files) {
      const { code, strings } = scanSource(readFileSync(file, "utf8"));
      const name = rel(file);
      if (new RegExp(`\\b(?:const|let|var|function|class|enum)\\s+(?:${OLD_CONSTANTS.join("|")})\\b`).test(code)) declaring.push(name);
      if (/\b(?:const|let|var|function)\s+anchoredDue\b/.test(code)) anchored.push(name);
      if (name.startsWith("apps/api/src/modules/")) {
        for (const text of strings) if (MOVED_CODES.includes(text)) literals.push(`${name}: "${text}"`);
      }
    }
    expect(declaring, "files that declare EVENT_PROBLEMS, STEP_PROBLEMS, MATTER_PROBLEMS or UPLOAD_CONFLICT").toEqual([]);
    expect(literals, "string literals equal to one of the 12 moved codes under apps/api/src/modules").toEqual([]);
    expect(anchored, "files that declare anchoredDue").toEqual([]);
    const repo = scanSource(readFileSync(path.join(root, "apps/api/src/modules/search/repo.ts"), "utf8")).code;
    expect(/\bnextSteps\b/.test(repo), "apps/api/src/modules/search/repo.ts mentions nextSteps").toBe(false);
  });
});

// --- Environment, compose, Caddy ---------------------------------------------------------------------------------------

/** The variables of the API's environment schema: the keys of the raw schema object. */
function schemaVariables(): string[] {
  const text = readText(root, "apps/api/src/config/env.ts");
  const start = text.indexOf("const RawEnvSchema = z.object({");
  const end = text.indexOf("\n});", start);
  expect(start, "the environment schema is in apps/api/src/config/env.ts").toBeGreaterThan(-1);
  return [...text.slice(start, end).matchAll(/^ {2}([A-Z][A-Z0-9_]*):/gm)].map((m) => m[1] as string);
}

function composeApiEnvironment(): Record<string, string> {
  const compose = parse(readText(root, "docker/compose.prod.yml")) as { services?: Record<string, { environment?: unknown }> };
  const environment = compose.services?.api?.environment;
  if (Array.isArray(environment)) {
    return Object.fromEntries(environment.map((line: string) => [line.split("=")[0] as string, line.split("=").slice(1).join("=")]));
  }
  return Object.fromEntries(Object.entries((environment ?? {}) as Record<string, unknown>).map(([key, value]) => [key, String(value)]));
}

const withoutComments = (text: string) => text.split(/\r?\n/).filter((line) => !line.trim().startsWith("#"));

/** The `log { … }` blocks of a Caddyfile, comments removed. */
function logBlocks(caddyfile: string): string[] {
  const text = withoutComments(caddyfile).join("\n");
  const blocks: string[] = [];
  for (const match of text.matchAll(/\blog\s*(?:\w+\s*)?\{/g)) {
    let depth = 1;
    let i = (match.index as number) + match[0].length;
    const start = i;
    while (i < text.length && depth > 0) {
      if (text[i] === "{") depth += 1;
      if (text[i] === "}") depth -= 1;
      i += 1;
    }
    blocks.push(text.slice(start, i - 1));
  }
  return blocks;
}

describe("AC-OPS-1: every API variable reaches the container and is documented", () => {
  it("AC-OPS-1: the compose api service passes each variable of the environment schema, deploy/.env.example documents each, Caddy still sets Strict-Transport-Security and its access log hides the token of /ical/ URIs", () => {
    const skipped = new Set(["FIXED_NOW", "DATABASE_URL", "STORAGE_FS_DIR"]);
    const variables = schemaVariables().filter((name) => !skipped.has(name));
    expect(variables.length, "the schema has variables").toBeGreaterThan(20);
    const passed = composeApiEnvironment();
    const example = readText(root, "deploy/.env.example");
    expect(variables.filter((name) => !(name in passed)), "variables the api service does not receive").toEqual([]);
    expect(variables.filter((name) => !new RegExp(`\\b${name}\\b`).test(example)), "variables deploy/.env.example does not document").toEqual([]);

    const caddyfile = readText(root, "docker/Caddyfile");
    expect(caddyfile).toContain("Strict-Transport-Security");
    const logs = logBlocks(caddyfile);
    expect(logs.length, "the Caddyfile has an access log").toBeGreaterThan(0);
    const filtered = logs.filter((block) => /\bfilter\b/.test(block) && /request>uri/.test(block) && (/ical/i.test(block) || /\bdelete\b/.test(block)));
    expect(filtered, "an access log whose filter changes request>uri so that the /ical/ token is not written").not.toHaveLength(0);
  });
});

describe("AC-OPS-5: production defaults", () => {
  it("AC-OPS-5: neither deployment file sets DEMO_MODE=true, the api receives DEMO_MODE with default false, Caddy defaults to 25MB and the upload limit is 20 MiB, below it", async () => {
    for (const file of ["deploy/.env.example", "docker/compose.prod.yml"]) {
      const offending = withoutComments(readText(root, file)).filter((line) => /\bDEMO_MODE\s*[:=]\s*[\x22\x27]?true\b/i.test(line));
      expect(offending, `${file} sets DEMO_MODE=true`).toEqual([]);
    }
    expect(composeApiEnvironment().DEMO_MODE, "the api service receives DEMO_MODE with the default false").toBe("${DEMO_MODE:-false}");
    expect(readText(root, "docker/Caddyfile")).toContain("{$MAX_BODY_SIZE:25MB}");
    const config = (await import(path.join(root, "apps/api/src/config/env.ts"))) as { loadConfig: (env: Record<string, string>) => { UPLOAD_MAX_BYTES: number } };
    const limit = config.loadConfig({ NODE_ENV: "test" }).UPLOAD_MAX_BYTES;
    expect(limit).toBe(20_971_520);
    expect(limit, "below the Caddy limit of 25 MB").toBeLessThan(25 * 1000 * 1000);
  });
});

describe("AC-OPS-4: Node 24", () => {
  it("AC-OPS-4: .nvmrc holds 24, engines.node is >=24, the four FROM node lines of the Dockerfiles and every node-version of the workflows name major 24", () => {
    expect(existsSync(path.join(root, ".nvmrc")), ".nvmrc exists").toBe(true);
    expect(existsSync(path.join(root, ".nvmrc")) ? readText(root, ".nvmrc").trim() : null).toBe("24");
    expect(readJson<{ engines?: { node?: string } }>(root, "package.json").engines?.node).toBe(">=24");
    const froms = ["docker/Dockerfile.api", "docker/Dockerfile.web"].flatMap((file) =>
      [...readText(root, file).matchAll(/^FROM\s+node:(\S+)/gim)].map((m) => `${file}: ${m[1] as string}`),
    );
    expect(froms, "four FROM node lines").toHaveLength(4);
    expect(froms.filter((line) => !/: 24(\.|-|@|$)/.test(line)), "FROM lines not on major 24").toEqual([]);
    const workflows = path.join(root, ".github/workflows");
    const values = readdirSync(workflows)
      .filter((name) => /\.ya?ml$/.test(name))
      .flatMap((name) => [...readText(root, `.github/workflows/${name}`).matchAll(/^\s*node-version:\s*[\x22\x27]?([^\s\x22\x27#]+)/gm)].map((m) => `${name}: ${m[1] as string}`));
    expect(values.length, "the workflows pin a node-version").toBeGreaterThan(0);
    expect(values.filter((line) => !/: 24(\.x|\.\d+(\.\d+)*)?$/.test(line)), "node-version values not on major 24").toEqual([]);
  });
});

describe("AC-OPS-6: the smoke run proves the storage", () => {
  it("AC-OPS-6: smoke-local.sh starts the storage profile, runs storage-init.sh and storage-check in the api container and stops on failure, and the prod job of ci.yml runs it", () => {
    const script = withoutComments(readText(root, "deploy/smoke-local.sh")).join("\n");
    expect(script, "the stack starts with the storage profile").toMatch(/--profile[ =]storage\b|COMPOSE_PROFILES=\S*storage/);
    expect(script, "storage-init.sh runs").toMatch(/deploy\/storage-init\.sh/);
    const check = script.split("\n").filter((line) => /node dist\/cli\/storage-check\.js/.test(line));
    expect(check, "node dist/cli/storage-check.js runs once").toHaveLength(1);
    expect(check[0], "in the api container").toMatch(/\b(?:exec|run)\b.*\bapi\b.*node dist\/cli\/storage-check\.js|\$\{?SC\[@\]\}?.*\b(?:exec|run)\b.*\bapi\b/);
    expect(check[0], "a failure is not swallowed").not.toMatch(/\|\|\s*(?:true|:)\s*$/);
    expect(script, "the script stops on a failing command").toMatch(/^set -\w*e/m);
    const ci = parse(readText(root, ".github/workflows/ci.yml")) as { jobs?: Record<string, { steps?: Array<{ run?: string }> }> };
    const prod = (ci.jobs?.prod?.steps ?? []).map((step) => step.run ?? "").join("\n");
    expect(prod, "the prod job runs the smoke script").toContain("deploy/smoke-local.sh");
  });
});

describe("AC-OPS-7: the operations documents", () => {
  it("AC-OPS-7: the four documents exist, the checklist holds the 12 items of the spec, deploy.md names the same-site rule, the storage profile, the seed and set-password commands and the demo flag, and the README links to all four", () => {
    const docs = ["docs/deploy.md", "docs/pre-production-checklist.md", "docs/dpa-template.md", "docs/subprocessors.md"];
    expect(docs.filter((file) => !existsSync(path.join(root, file))), "missing documents").toEqual([]);

    const checklist = readText(root, "docs/pre-production-checklist.md");
    const items = checklist.split(/\r?\n/).filter((line) => /^\s*(?:\d{1,2}[.)]|[-*]\s+\[[ xX]\])\s+\S/.test(line));
    expect(items, "the 12 items of SPEC 11.4").toHaveLength(12);
    const topics: Array<[string, RegExp]> = [
      ["the templates reviewed by a lawyer", /template/i], ["commercial agreement and IP", /\bIP\b|commercial/i], ["the data-processing agreement", /DPA|data.processing/i],
      ["host, encryption and restore drill", /restore/i], ["an EU mail provider", /mail provider|SMTP/i], ["the DPIA screening", /DPIA/i],
      ["malware scanning", /malware/i], ["myDATA", /myDATA/i], ["name and trademark", /trademark/i], ["the iCal feed with real data", /iCal/i],
      ["DEMO_MODE=false", /DEMO_MODE=false/], ["one run of smoke-local.sh", /smoke-local\.sh/],
    ];
    expect(topics.filter(([, pattern]) => !pattern.test(checklist)).map(([name]) => name), "topics of SPEC 11.4 the checklist does not mention").toEqual([]);

    const deploy = readText(root, "docs/deploy.md");
    expect(deploy, "the same-site rule").toMatch(/same-site/i);
    expect(deploy, "the storage profile").toMatch(/\bstorage\b.*profile|profile.*\bstorage\b|COMPOSE_PROFILES=storage/i);
    for (const needle of ["deploy/storage-init.sh", "node dist/seed.js", "node dist/cli/set-password.js"]) expect(deploy, needle).toContain(needle);
    expect(deploy, "DEMO_MODE=true belongs on a demonstration server only").toMatch(/DEMO_MODE=true/);
    expect(deploy, "the demonstration server").toMatch(/demonstration|demo server/i);

    const readme = readText(root, "README.md");
    for (const file of docs) expect(readme, `README links to ${file}`).toMatch(new RegExp(`\\]\\((?:\\./)?${file.replace(/[.]/g, "\\.")}(?:#[^)]*)?\\)`));
  });
});
