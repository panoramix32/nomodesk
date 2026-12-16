// Wave 4 acceptance tests of the repository: the operations documents after the first-administrator command and the
// canonical feed path, and the production smoke script that proves the feed path on the real stack. The smoke run itself
// needs Docker and runs in the `prod` job of CI; these tests read the script and the scripts it runs as text, found from this
// package by walking up to pnpm-workspace.yaml, so a worktree checks its own copy.
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findRepoRoot, readText } from "../src/repo.js";

const root = findRepoRoot();

// --- Documents ----------------------------------------------------------------------------------------------------------

/** The text under a level-2 heading, up to the next level-2 heading. */
function sectionOf(markdown: string, heading: string): string {
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex((line) => new RegExp(`^##\\s+${heading}\\s*$`, "i").test(line));
  expect(start, `docs/deploy.md has a section "${heading}"`).toBeGreaterThan(-1);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^##\s/.test(line));
  return (end === -1 ? rest : rest.slice(0, end)).join("\n");
}

const sentencesOf = (text: string): string[] =>
  text
    .split(/(?<=[.!?])\s+|\n{2,}/)
    .map((sentence) => sentence.replace(/\s+/g, " ").trim())
    .filter((sentence) => sentence.length > 0);

const CHECKLIST_ITEM = /^\s*(?:\d{1,2}[.)]|[-*]\s+\[[ xX]\])\s+\S/;
const ITEM_ELEVEN = /^\s*(?:[-*]\s+\[[ xX]\]\s+)?11[.)]/;

/** The ways the document used to say that nothing creates the first administrator. */
const NO_FIRST_ADMIN = [
  /\bno first administrator\b/i,
  /\bno (?:other )?command\b[^.]*\bfirst admin/i,
  /\b(?:create-admin|command)\b[^.]*\bis planned\b/i,
  /\bplanned\b[^.]*\bcreate-admin\b/i,
  /\bcannot close before\b/i,
];

describe("AC-OPS-10: the operations documents after the first-administrator command", () => {
  const deploy = () => readText(root, "docs/deploy.md");

  it("AC-OPS-10: the first-deploy section of docs/deploy.md names node dist/cli/create-admin.js with --practice, --name and --email and says that the password is read from standard input", () => {
    const section = sectionOf(deploy(), "First deploy");
    expect(section, "the command").toContain("node dist/cli/create-admin.js");
    for (const option of ["--practice", "--name", "--email"]) expect(section, option).toContain(option);
    expect(section, "the password comes from standard input").toMatch(/standard input/i);
  });

  it("AC-OPS-10: docs/deploy.md holds no sentence that says no command creates the first administrator, and its Known gaps section names neither the first administrator nor percent-encoded feed paths", () => {
    const text = deploy();
    const offending = sentencesOf(text).filter((sentence) => NO_FIRST_ADMIN.some((pattern) => pattern.test(sentence)));
    expect(offending, "sentences that say no command creates the first administrator").toEqual([]);
    const gaps = sectionOf(text, "Known gaps");
    expect(gaps, "Known gaps names no first administrator").not.toMatch(/first administrator/i);
    expect(gaps, "Known gaps names no percent-encoded feed path").not.toMatch(/percent-encoded/i);
    expect(text, "the document no longer lists the percent-encoded spelling as an open gap").not.toMatch(/Known gap[^\n]*percent-encoded/i);
  });

  it("AC-OPS-10: docs/deploy.md states that the calendar feed is served on its canonical path only", () => {
    const stated = sentencesOf(deploy()).filter((sentence) => /canonical/i.test(sentence) && /\bonly\b/i.test(sentence) && /feed|ical/i.test(sentence));
    expect(stated, "a sentence about the canonical path of the feed").not.toEqual([]);
  });

  it("AC-OPS-10: docs/pre-production-checklist.md still holds exactly 12 items and its item 11 names create-admin", () => {
    const checklist = readText(root, "docs/pre-production-checklist.md");
    const lines = checklist.split(/\r?\n/);
    const isItem = (line: string) => CHECKLIST_ITEM.test(line);
    const items = lines.filter(isItem);
    expect(items, "12 items").toHaveLength(12);
    const start = lines.findIndex((line) => isItem(line) && ITEM_ELEVEN.test(line));
    expect(start, "item 11 is in the checklist").toBeGreaterThan(-1);
    const rest = lines.slice(start + 1);
    const next = rest.findIndex((line) => isItem(line));
    const item11 = [lines[start], ...(next === -1 ? rest : rest.slice(0, next))].join("\n");
    expect(item11, "item 11 names create-admin").toContain("create-admin");
  });
});

// --- The smoke script ---------------------------------------------------------------------------------------------------

interface Script {
  file: string;
  text: string;
  lines: string[];
}

/** deploy/smoke-local.sh and, transitively, the files under deploy/ that a script names. */
function smokeScripts(): Script[] {
  const found = new Map<string, Script>();
  const queue = ["deploy/smoke-local.sh"];
  while (queue.length > 0) {
    const file = queue.shift() as string;
    if (found.has(file) || !existsSync(path.join(root, file))) continue;
    const text = readText(root, file);
    found.set(file, { file, text, lines: text.split(/\r?\n/) });
    for (const match of text.matchAll(/\bdeploy\/([A-Za-z0-9._-]+\.(?:mjs|js|sh))\b/g)) queue.push(`deploy/${match[1] as string}`);
  }
  return [...found.values()];
}

const FAILS = /\b(?:die|fail)\b|exit 1|throw /;
const QUOTE = "[\"'`]";
const POST_FEED = new RegExp(
  `${QUOTE}POST${QUOTE}[^\\n]{0,80}\\/me\\/calendar-feed|\\/me\\/calendar-feed[^\\n]{0,80}POST|-X\\s+POST[^\\n]*calendar-feed`,
);
const NAMES_THE_TOKEN = "[A-Za-z_]*(?:token|feed)[A-Za-z_]*";
const TOKEN_CHECK = new RegExp(
  `\\*"\\$\\{?${NAMES_THE_TOKEN}\\}?"\\*|\\.includes\\(\\s*${NAMES_THE_TOKEN}\\s*\\)|grep\\s+-[A-Za-z]*[Fq][A-Za-z]*\\s[^\\n]*\\$\\{?${NAMES_THE_TOKEN}`,
  "i",
);
const PRINTING = new RegExp(
  "^\\s*(?:echo|printf|log|warn|die)\\b|console\\.(?:log|error|warn|info)|process\\.(?:stdout|stderr)\\.write|\\bsay\\(|\\bfail\\(",
);
const TOKEN_INTERPOLATED = new RegExp(
  "\\$\\{?[A-Za-z_]*(?:token|feed_?url|feed_?path)\\b|\\$\\{[^}]*(?:token|feedUrl|feedPath)[^}]*\\}",
  "i",
);
const ENCODED_FEED = new RegExp("%69cal\\/[^\\s\"']*nomodesk\\.ics");
const TRACING = /\bset\s+-[A-Za-z]*x|xtrace|\b(?:bash|sh)\s+-[A-Za-z]*x\b/;

/** The script that creates the feed, asserted to exist so that every test of this block fails while the check is missing. */
function feedCreator(): Script {
  const creator = smokeScripts().find((script) => /\/me\/calendar-feed/.test(script.text));
  expect(creator, "a script of the smoke run creates a calendar feed with /me/calendar-feed").toBeDefined();
  return creator as Script;
}

/** The lines from the first one that matches the pattern, as many as the span says. */
const linesFrom = (script: Script, pattern: RegExp, span: number): string => {
  const at = script.lines.findIndex((line) => pattern.test(line));
  return at === -1 ? "" : script.lines.slice(at, at + span).join("\n");
};

describe("AC-ICAL-9: the production smoke run checks the feed path", () => {
  it("AC-ICAL-9: the smoke run signs in, creates a calendar feed with POST /me/calendar-feed, requests its URL and stops unless the answer is 200", () => {
    const creator = feedCreator();
    expect(creator.text, "it signs in").toContain("/auth/sign-in/email");
    expect(creator.text, "with POST").toMatch(POST_FEED);
    expect(creator.text, "it requests the URL of the feed").toContain("nomodesk.ics");
    const afterRequest = creator.lines.slice(creator.lines.findIndex((line) => /nomodesk\.ics/.test(line))).join("\n");
    expect(afterRequest, "the answer is compared with 200").toMatch(/\b200\b/);
    expect(afterRequest, "and a different answer stops the run").toMatch(FAILS);
  });

  it("AC-ICAL-9: the smoke run stops unless Caddy's output holds an /ical/REDACTED/ line and holds the token of the feed 0 times, then requests /%69cal/<token>/nomodesk.ics and stops unless the answer is 404", () => {
    feedCreator();
    const scripts = smokeScripts();
    const all = scripts.flatMap((script) => script.lines.map((line, index) => ({ script, line, index })));
    const redacted = all.filter(({ line }) => line.includes("/ical/REDACTED/"));
    expect(redacted, "a check for the /ical/REDACTED/ line").not.toEqual([]);
    expect(
      redacted.some(({ script, index }) => FAILS.test(script.lines.slice(Math.max(0, index - 3), index + 4).join("\n"))),
      "a missing /ical/REDACTED/ line stops the run",
    ).toBe(true);

    const tokenCheck = all.filter(({ line }) => TOKEN_CHECK.test(line));
    expect(tokenCheck, "a check that Caddy's output does not hold the token of the feed").not.toEqual([]);
    expect(
      tokenCheck.some(({ script, index }) => FAILS.test(script.lines.slice(Math.max(0, index - 3), index + 4).join("\n"))),
      "the token in Caddy's output stops the run",
    ).toBe(true);

    const encoded = scripts.find((script) => ENCODED_FEED.test(script.text));
    expect(encoded, "a script requests the same token as /%69cal/<token>/nomodesk.ics").toBeDefined();
    const around = linesFrom(encoded as Script, new RegExp("%69cal[/]"), 14);
    expect(around, "the answer is compared with 404").toMatch(/\b404\b/);
    expect(around, "and any other answer stops the run").toMatch(FAILS);
  });

  it("AC-ICAL-9: the scripts of the smoke run never print the token of the feed and never trace their commands", () => {
    feedCreator();
    const scripts = smokeScripts();
    for (const script of scripts) {
      expect(script.text, `${script.file} does not trace its commands`).not.toMatch(TRACING);
    }
    const leaking = scripts.flatMap((script) =>
      script.lines
        .filter((line) => !/^\s*#/.test(line) && PRINTING.test(line) && TOKEN_INTERPOLATED.test(line))
        .map((line) => `${script.file}: ${line.trim()}`),
    );
    expect(leaking, "print statements that interpolate the token or the URL of the feed").toEqual([]);
  });
});
