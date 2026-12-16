// Builder integration tests of `create-admin` (SPEC §6, ADR-34), run as the container runs it: a child process with
// the worker schema's DATABASE_URL and nothing else inherited. Concurrency beyond two runs, the password refused on
// the command line in both spellings, what reaches standard output and standard error, the data guard in its edge
// cases and the password rule. Self-contained (src/ compiles on its own): the worker schema comes from
// test/setup/db.ts through DATABASE_URL.
import { spawn } from "node:child_process";
import path from "node:path";
import type { Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { MIGRATIONS_TABLE } from "../db/migrate.js";
import type { AuditRecorder } from "../lib/audit.js";

const SCRIPT = "src/cli/create-admin.ts";
const apiDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const EMAIL = "maria@builder.example";
const ARGS = ["--practice", "Γραφείο Ελέγχου", "--name", "Μαρία Ελέγχου", "--email", EMAIL];
const PASSWORD = "fake-test-pass-16";
const AUTH_SECRET = "builder-fake-test-secret-for-boot-checks-0123";
const WEB_ORIGIN = "http://localhost:3000";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
const apps: FastifyInstance[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});
afterAll(async () => {
  await pool.end();
});

async function sql<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  return (await pool.query(text, params)).rows as T[];
}

async function count(table: string, where = "true", params: unknown[] = []): Promise<number> {
  const rows = await sql<{ n: string }>(`select count(*)::text as n from ${table} where ${where}`, params);
  return Number(rows[0]?.n ?? 0);
}

/** Empties every data table of the worker schema (the search_path of DATABASE_URL), never the migration journal. */
async function truncateAll(): Promise<void> {
  const tables = await sql<{ name: string }>(
    `select tablename as name from pg_tables where schemaname = current_schema() and tablename <> $1`,
    [MIGRATIONS_TABLE],
  );
  if (tables.length > 0) await sql(`truncate table ${tables.map((t) => `"${t.name}"`).join(", ")} restart identity cascade`);
}

const noAudit: AuditRecorder = { record: async () => {} };

async function signsIn(email: string, password: string): Promise<number> {
  const app = await buildApp({ audit: noAudit, config: { LOG_LEVEL: "silent", CORS_ORIGINS: [WEB_ORIGIN] } as never });
  apps.push(app);
  const res = await app.inject({
    method: "POST",
    url: "/auth/sign-in/email",
    headers: { origin: WEB_ORIGIN, "content-type": "application/json" },
    payload: { email, password },
  });
  return res.statusCode;
}

async function created(): Promise<[number, number, number, number]> {
  return [await count("practices"), await count("people"), await count("auth_user"), await count("audit_log")];
}

interface CliResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  output: string;
}

/** The environment of a run: the worker schema's DATABASE_URL, DEMO_MODE=false, nothing inherited else. */
function cliEnv(extra: Record<string, string> = {}): Record<string, string> {
  return {
    PATH: process.env.PATH ?? "",
    HOME: process.env.HOME ?? "",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    DATABASE_URL: process.env.DATABASE_URL ?? "",
    AUTH_SECRET,
    DEMO_MODE: "false",
    FIXED_NOW: "2026-12-14T09:00:00+02:00",
    ...extra,
  };
}

/** Starts the command; standard input (and descriptor 3 when asked) stay open until the caller ends them. */
function start(args: string[], options: { env?: Record<string, string>; fd3?: boolean } = {}) {
  const child = spawn(process.execPath, ["--conditions=@nomodesk/source", "--import", "tsx", SCRIPT, ...args], {
    cwd: apiDir,
    env: options.env ?? cliEnv(),
    stdio: options.fd3 ? ["pipe", "pipe", "pipe", "pipe"] : ["pipe", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout?.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
  child.stderr?.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
  child.stdin?.on("error", () => {});
  const timer = setTimeout(() => child.kill("SIGKILL"), 90_000);
  const done = new Promise<CliResult>((resolve) => {
    child.once("close", (exitCode) => {
      clearTimeout(timer);
      resolve({ exitCode, stdout, stderr, output: `${stdout}\n${stderr}` });
    });
  });
  const extra = options.fd3 ? (child.stdio[3] as Writable | null) : null;
  extra?.on("error", () => {});
  return { stdin: child.stdin as Writable, fd3: extra, done };
}

function run(args: string[], stdin: string, env?: Record<string, string>): Promise<CliResult> {
  const handle = start(args, env ? { env } : {});
  handle.stdin.end(stdin);
  return handle.done;
}

function runWithFd3(args: string[], fd3: string, stdin: string): Promise<CliResult> {
  const handle = start(args, { fd3: true });
  handle.stdin.end(stdin);
  handle.fd3?.end(fd3);
  return handle.done;
}

/** Nothing sensitive in either stream: no password, no connection string, no auth secret, no stack trace. */
function expectNothingSecret(result: CliResult, secrets: string[]): void {
  const dbUrl = process.env.DATABASE_URL ?? "";
  for (const secret of [...secrets, dbUrl, AUTH_SECRET].filter((value) => value !== "")) {
    expect(result.output).not.toContain(secret);
  }
  expect(result.output).not.toMatch(/\n\s+at /);
  expect(result.output).not.toMatch(/postgres(ql)?:\/\//);
}

/**
 * Starts `n` runs whose standard input stays open, waits until every one has passed its first look at the data (its
 * connection is idle after the count of `people`, seen in pg_stat_activity) and so is waiting for the password, then
 * hands all of them the password at once: the transactions start within milliseconds of each other, which is the race
 * the advisory lock must decide. Process start-up jitter alone would serialise them and prove nothing.
 */
async function runTogether(n: number, args: string[], stdin: string): Promise<CliResult[]> {
  const since = (await sql<{ t: string }>(`select now()::text as t`))[0]?.t;
  const handles = Array.from({ length: n }, () => start(args));
  const deadline = Date.now() + 60_000;
  for (;;) {
    const waiting = await count(
      "pg_stat_activity",
      `datname = current_database() and application_name = 'nomodesk-api' and state = 'idle' and query like '%from "people"%' and backend_start >= $1::timestamptz`,
      [since],
    );
    if (waiting >= n || Date.now() > deadline) break;
    await new Promise((resolve) => setImmediate(resolve));
  }
  for (const handle of handles) handle.stdin.end(stdin);
  return Promise.all(handles.map((handle) => handle.done));
}


describe("create-admin under concurrency", () => {
  it("of three runs that reach the transaction together exactly one creates, the others exit 3, and one of each row exists", async () => {
    await truncateAll();
    const results = await runTogether(3, ARGS, `${PASSWORD}\n`);
    expect(results.map((r) => r.exitCode).sort()).toEqual([0, 3, 3]);
    expect(await created()).toEqual([1, 1, 1, 1]);
    for (const result of results) expectNothingSecret(result, [PASSWORD]);
  }, 120_000);
});

describe("create-admin and the password on the command line", () => {
  it("--password <value> and --password=<value> exit 64, create nothing and never echo the value", async () => {
    await truncateAll();
    for (const args of [
      [...ARGS, "--password", PASSWORD],
      [...ARGS, `--password=${PASSWORD}`],
    ]) {
      const result = await run(args, `${PASSWORD}\n`);
      expect(result.exitCode).toBe(64);
      expectNothingSecret(result, [PASSWORD]);
      expect(result.stdout).toBe("");
    }
    expect(await created()).toEqual([0, 0, 0, 0]);
  }, 60_000);
});

describe("create-admin output", () => {
  it("success names the practice and the address on one line and nothing secret; a database error says nothing of the URL", async () => {
    await truncateAll();
    const ok = await run(ARGS, `${PASSWORD}\n`);
    expect(ok.exitCode).toBe(0);
    expect(ok.stdout.trim().split("\n")).toHaveLength(1);
    expect(ok.stdout).toContain("Γραφείο Ελέγχου");
    expect(ok.stdout).toContain(EMAIL);
    expect(ok.stderr).toBe("");
    expectNothingSecret(ok, [PASSWORD]);

    const badUrl = "postgres://app:fake-db-password-not-a-secret@127.0.0.1:1/nowhere";
    const down = await run(ARGS, `${PASSWORD}\n`, cliEnv({ DATABASE_URL: badUrl }));
    expect(down.exitCode).toBe(1);
    expect(down.output).toMatch(/[Α-Ωα-ωά-ώ]/);
    expect(down.output).not.toContain("fake-db-password-not-a-secret");
    expectNothingSecret(down, [PASSWORD, badUrl]);
  }, 60_000);
});

describe("create-admin data guard", () => {
  it("a practice without a person, and a practice whose only person is external, each refuse with 3 and no change", async () => {
    await truncateAll();
    await sql(`insert into practices (name) values ('Μόνο γραφείο')`);
    const onPractice = await run(ARGS, `${PASSWORD}\n`);
    expect(onPractice.exitCode).toBe(3);
    expect(await created()).toEqual([1, 0, 0, 0]);

    await sql(`insert into people (practice_id, kind, full_name, initials) select id, 'external', 'Εξωτερικός Συνεργάτης', 'ΕΣ' from practices`);
    const onExternal = await run(ARGS, `${PASSWORD}\n`);
    expect(onExternal.exitCode).toBe(3);
    expect(await created()).toEqual([1, 1, 0, 0]);
  }, 60_000);

  it("a login left in auth_user with the same address exits 1 with nothing half-created", async () => {
    await truncateAll();
    await sql(`insert into auth_user (id, name, email) values ('fake-leftover-login', 'leftover', $1)`, [EMAIL]);
    const result = await run([...ARGS.slice(0, 5), EMAIL.toUpperCase()], `${PASSWORD}\n`);
    expect(result.exitCode).toBe(1);
    expect(result.output).toMatch(/[Α-Ωα-ωά-ώ]/);
    expectNothingSecret(result, [PASSWORD]);
    expect(await created()).toEqual([0, 0, 1, 0]);
    expect(await count("auth_account")).toBe(0);
  }, 60_000);
});

describe("create-admin password rule", () => {
  it("129 characters and empty input exit 1 with nothing written; 128 characters pass", async () => {
    await truncateAll();
    expect((await run(ARGS, `${"p".repeat(129)}\n`)).exitCode).toBe(1);
    expect((await run(ARGS, "")).exitCode).toBe(1);
    expect(await created()).toEqual([0, 0, 0, 0]);
    const long = `fake-${"q".repeat(123)}`;
    expect(long).toHaveLength(128);
    expect((await run(ARGS, `${long}\n`)).exitCode).toBe(0);
    expect(await signsIn(EMAIL, long)).toBe(200);
  }, 90_000);

  it("Greek letters and inner spaces are kept as typed and a CRLF ending is dropped, on stdin and on a descriptor", async () => {
    const greek = "κωδικός δοκιμής test";
    await truncateAll();
    expect((await run(ARGS, `${greek}\r\nsecond line\r\n`)).exitCode).toBe(0);
    expect(await signsIn(EMAIL, greek)).toBe(200);
    expect(await signsIn(EMAIL, greek.replace(/ /g, ""))).toBeGreaterThanOrEqual(400);

    await truncateAll();
    const viaFd = await runWithFd3([...ARGS, "--password-fd", "3"], `${greek}\r\n`, "ignored-stdin-not-a-secret\n");
    expect(viaFd.exitCode).toBe(0);
    expect(await signsIn(EMAIL, greek)).toBe(200);
  }, 90_000);
});
