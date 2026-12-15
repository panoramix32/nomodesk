// The logger's hook reduces every error object a log call receives, but it cannot see an error that a caller has
// already turned into text. This scan keeps such calls out of apps/api/src (tests excluded). It is deliberately narrow:
//   - logger calls (`log.<level>(`, `logger.<level>(`, `child.<level>(`, `child[level](`, also as `request.log.…`):
//     an argument that interpolates an error (`${err…}`, `${error…}`, `${e…}`, `${cause…}`, `${reason…}`), reads its
//     message (`err.message`, `error?.message`, …) or stringifies it (`String(err)`);
//   - console calls: an error interpolated as above, or an error identifier passed as a whole (`console.error(err)`).
// `console.error(err.message)` on a ConfigError (variable names only) and process.stderr writes are not matched.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("..", import.meta.url));
const ERR = String.raw`(?:err|error|e|cause|reason)`;
const LOG_CALL = /\b(?:log|logger|child)\s*(?:\.\s*(?:trace|debug|info|warn|error|fatal)|\[[^\]\n]+\])\s*\(/g;
const CONSOLE_CALL = /\bconsole\s*\.\s*(?:log|info|warn|error|debug)\s*\(/g;
const INTERPOLATED = new RegExp(String.raw`\$\{\s*${ERR}\b`);
const MESSAGE_READ = new RegExp(String.raw`\b${ERR}\s*(?:\?\.|\.)\s*message\b`);
const STRINGIFIED = new RegExp(String.raw`\bString\(\s*${ERR}\s*\)`);
const WHOLE_ERROR_ARG = new RegExp(String.raw`(?:^|,)\s*${ERR}\s*(?:,|$)`);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return name.endsWith(".ts") && !name.endsWith(".test.ts") ? [full] : [];
  });
}

/** The text between the call's opening parenthesis and its matching closing one. */
function argumentsAt(source: string, openParen: number): string {
  let depth = 0;
  for (let i = openParen; i < source.length; i += 1) {
    if (source[i] === "(") depth += 1;
    else if (source[i] === ")") {
      depth -= 1;
      if (depth === 0) return source.slice(openParen + 1, i);
    }
  }
  return source.slice(openParen + 1);
}

interface Finding {
  file: string;
  line: number;
  call: string;
}

function findErrorTextInLogCalls(file: string, source: string): { calls: number; findings: Finding[] } {
  const findings: Finding[] = [];
  let calls = 0;
  const scan = (pattern: RegExp, bad: (args: string) => boolean) => {
    for (const match of source.matchAll(pattern)) {
      calls += 1;
      const open = (match.index ?? 0) + match[0].length - 1;
      const args = argumentsAt(source, open);
      if (bad(args)) {
        findings.push({ file, line: source.slice(0, match.index).split("\n").length, call: `${match[0]}${args})`.slice(0, 160) });
      }
    }
  };
  scan(LOG_CALL, (args) => INTERPOLATED.test(args) || MESSAGE_READ.test(args) || STRINGIFIED.test(args));
  scan(CONSOLE_CALL, (args) => INTERPOLATED.test(args) || STRINGIFIED.test(args) || WHOLE_ERROR_ARG.test(args.trim()));
  return { calls, findings };
}

describe("log calls in apps/api/src", () => {
  it("never turn an error into log text themselves", () => {
    let calls = 0;
    const findings: Finding[] = [];
    for (const file of sourceFiles(SRC)) {
      const result = findErrorTextInLogCalls(path.relative(SRC, file), readFileSync(file, "utf8"));
      calls += result.calls;
      findings.push(...result.findings);
    }
    expect(calls, "the scan found the API's log calls").toBeGreaterThan(15);
    expect(findings).toEqual([]);
  });

  it("the scan flags each pattern it is meant to catch and leaves safe calls alone", () => {
    const flagged = [
      'request.log.error({ err }, `lookup failed: ${err.message}`);',
      "app.log.warn(`failed ${error}`);",
      "log.error({}, error?.message);",
      "child[level]({}, String(e));",
      "console.error(err);",
      "console.warn(`x ${cause.message}`);",
    ];
    for (const source of flagged) expect(findErrorTextInLogCalls("x.ts", source).findings, source).toHaveLength(1);
    const safe = [
      'request.log.error({ err, code }, "request failed");',
      'log.info({ job: job.name }, "job completed");',
      "console.error(err.message);",
      'child[logLevel]({}, message);',
    ];
    for (const source of safe) expect(findErrorTextInLogCalls("x.ts", source).findings, source).toEqual([]);
  });
});
