// Shared plumbing of the wave 4 acceptance tests of the API (Idempotency-Key, migration 0002, create-admin, people and
// mail rules, the calendar feed path): keyed requests, the stored-answer table read through the catalogue and plain SQL,
// a schema migrated only as far as an earlier migration, a command run with a pipe on file descriptor 3, and a signed-in
// world (real sessions) that also takes a log stream and an injected mailer. Everything goes through the public HTTP
// surface, a child process or SQL on the worker schema; nothing here imports a module that does not exist yet.
import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { LightMyRequestResponse } from "fastify";
import type { DestinationStream } from "pino";
import type { Writable } from "node:stream";
import { expect } from "vitest";
import { MIGRATIONS_FOLDER, runMigrations } from "../../../src/db/migrate.js";
import type { Mailer } from "../../../src/modules/mail/mailer.js";
import { createTestApp, truncateAll, type TestApp } from "../index.js";
import { testSchema } from "../../setup/pg.js";
import type { CliResult } from "./cli.js";
import { signIn, WEB_ORIGIN, withCookie, type Signed } from "./http.js";
import { createOffice, INITIAL_PASSWORD, sql, type Office } from "./office.js";
import type { Method } from "./wave2.js";
import { API_URL, WEB_URL, type AuthWorld, type Who } from "./wave3-office.js";
import type { OwnSchema } from "./wave3-data.js";

const apiDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

export const IDEMPOTENCY_HEADER_NAME = "idempotency-key";

/** A key of 24 characters of `A-Za-z0-9-_` made from a label: stable, so a test names the same key each time. */
export const keyOf = (label: string): string => `${label.replace(/[^A-Za-z0-9_-]/g, "-")}-0123456789-abcdefghij`.slice(0, 24);

/** A request as the named caller (fake session by header) with an Idempotency-Key header. */
export function keyed(
  app: TestApp,
  who: string,
  method: Method,
  url: string,
  payload: unknown,
  key: string,
): Promise<LightMyRequestResponse> {
  return app.inject({
    method,
    url,
    headers: { "x-test-person": who, [IDEMPOTENCY_HEADER_NAME]: key },
    ...(payload === undefined ? {} : { payload: payload as object }),
  });
}

/** True when the table exists in the worker schema (read from the catalogue, so a missing table is an assertion). */
export async function tableExists(table: string, schema: string = testSchema()): Promise<boolean> {
  const rows = await sql<{ n: string }>(
    `select count(*)::text as n from information_schema.tables where table_schema = $1 and table_name = $2`,
    [schema, table],
  );
  return rows[0]?.n === "1";
}

/** Asserts that `idempotency_keys` exists: a test that reads it fails here, on an assertion, while the table is missing. */
export async function expectIdempotencyTable(): Promise<void> {
  expect(await tableExists("idempotency_keys"), "the table idempotency_keys exists in the migrated schema").toBe(true);
}

export interface QuickEntry {
  id: string;
  minutes: number;
  author_person_id: string;
}

/** The quick entries of a step (source `quick`), oldest first. */
export const quickEntries = (stepId: string): Promise<QuickEntry[]> =>
  sql<QuickEntry>(
    `select id, minutes, author_person_id from events where source = 'quick' and source_action_id = $1 order by created_at, id`,
    [stepId],
  );

/** Stored answers, newest first, optionally of one key. */
export const storedRows = (key?: string): Promise<Array<Record<string, unknown>>> =>
  key === undefined
    ? sql(`select * from idempotency_keys order by created_at desc`)
    : sql(`select * from idempotency_keys where key = $1 order by created_at desc`, [key]);

// --- A schema migrated only as far as an earlier migration ----------------------------------------------------------

/** Applies the first `count` migrations of the journal to the schema behind `url` (a journal and a folder that hold only those). */
export async function migrateFirst(url: string, count: number): Promise<void> {
  const dir = mkdtempSync(path.join(tmpdir(), "nomodesk-w4-mig-"));
  try {
    const journal = JSON.parse(readFileSync(path.join(MIGRATIONS_FOLDER, "meta", "_journal.json"), "utf8")) as {
      entries: Array<{ idx: number; tag: string }>;
    };
    const entries = journal.entries.filter((entry) => entry.idx < count);
    expect(entries, `the journal holds the first ${count} migrations`).toHaveLength(count);
    mkdirSync(path.join(dir, "meta"));
    for (const entry of entries) copyFileSync(path.join(MIGRATIONS_FOLDER, `${entry.tag}.sql`), path.join(dir, `${entry.tag}.sql`));
    writeFileSync(path.join(dir, "meta", "_journal.json"), JSON.stringify({ ...journal, entries }));
    await runMigrations(url, { migrationsFolder: dir });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export interface TwoEntryWorld {
  practiceId: string;
  personId: string;
  matterId: string;
  firstEventId: string;
  secondEventId: string;
}

/** One practice, one person, one matter with 2 entries, written to a schema of its own (migrated as far as 0001). */
export async function insertTwoEntryWorld(db: OwnSchema): Promise<TwoEntryWorld> {
  const one = async (text: string, params: unknown[]) => ((await db.query<{ id: string }>(text, params))[0] as { id: string }).id;
  const practiceId = await one(`insert into practices (name) values ('Γραφείο δοκιμής') returning id`, []);
  const personId = await one(
    `insert into people (practice_id, kind, full_name, initials, role_title, office, email, default_rate_cents, is_admin, active)
     values ($1, 'user', 'Μαρία Δοκιμής', 'ΜΔ', 'Εταίρος', 'Κέντρο', 'maria@office.example.test', 15000, true, true) returning id`,
    [practiceId],
  );
  const clientId = await one(
    `insert into clients (practice_id, name, type, name_search, created_by) values ($1, 'Πελάτης δοκιμής', 'legal', 'πελατης δοκιμης', $2) returning id`,
    [practiceId, personId],
  );
  const categoryId = await one(`insert into categories (practice_id, name, group_name, sort_order) values ($1, 'Ενοχικό', 'Αστικό', 1) returning id`, [practiceId]);
  const matterId = await one(
    `insert into matters (practice_id, client_id, code, year, seq, category_id, title, title_search, status, lead_person_id, opened_on, created_by)
     values ($1, $2, 'Φ-2026/001', 2026, 1, $3, 'Φάκελος δοκιμής', 'φακελος δοκιμης', 'active', $4, '2026-10-01', $4) returning id`,
    [practiceId, clientId, categoryId, personId],
  );
  const event = (note: string) =>
    one(
      `insert into events (practice_id, matter_id, occurred_on, minutes, kind, note, author_person_id, created_by)
       values ($1, $2, '2026-12-01', 0, 'note', $3, $4, $4) returning id`,
      [practiceId, matterId, note, personId],
    );
  return { practiceId, personId, matterId, firstEventId: await event("Πρώτη σημείωση"), secondEventId: await event("Δεύτερη σημείωση") };
}

// --- A command with a pipe on file descriptor 3 ---------------------------------------------------------------------

/** Like `runCli`, with `fd3` written to file descriptor 3 of the child and then closed. */
export function runCliWithFd3(
  script: string,
  args: string[],
  env: Record<string, string>,
  fd3: string,
  stdin = "",
  timeoutMs = 90_000,
): Promise<CliResult> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["--conditions=@nomodesk/source", "--import", "tsx", script, ...args], {
      cwd: apiDir,
      env,
      stdio: ["pipe", "pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr?.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.stdin?.on("error", () => {});
    child.stdin?.end(stdin);
    const extra = child.stdio[3] as Writable | null | undefined;
    extra?.on("error", () => {});
    extra?.end(fd3);
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.once("close", (exitCode) => {
      clearTimeout(timer);
      resolve({ exitCode, stdout, stderr, output: `${stdout}\n${stderr}` });
    });
  });
}

// --- A signed-in world with a log stream and an injected mailer ------------------------------------------------------

export interface AuthWorldW4 extends AuthWorld {
  /** The office as the fixtures made it (MT admin, NP, TL). */
  office: Office;
}

/**
 * Like the wave 3 `authWorld` (a small office whose three users have signed in through Better Auth), and it also takes
 * the stream the logs go to, so a test can read what the api logged.
 */
export async function authWorldW4(
  options: { config?: Record<string, unknown>; mailer?: Pick<Mailer, "send" | "enabled">; logStream?: DestinationStream } = {},
): Promise<AuthWorldW4> {
  await truncateAll();
  const office = await createOffice({ logins: true });
  const app = await createTestApp({
    config: { CORS_ORIGINS: [WEB_ORIGIN], PUBLIC_WEB_URL: WEB_URL, PUBLIC_API_URL: API_URL, ...options.config } as never,
    ...(options.mailer ? { mailer: options.mailer } : {}),
    ...(options.logStream ? { logStream: options.logStream } : {}),
  });
  const signed = {} as Record<Who, Signed>;
  for (const who of ["mt", "np", "tl"] as const) {
    signed[who] = await signIn(app, office[who].email, INITIAL_PASSWORD);
    expect(signed[who].res.statusCode, `${who} signs in`).toBe(200);
  }
  return {
    app,
    office,
    signed,
    api: (who, method, url, payload) =>
      who === null
        ? app.inject({ method, url, ...(payload === undefined ? {} : { payload: payload as object }) })
        : withCookie(app, signed[who].header, method, url, payload),
  };
}

/** `%XX` of the first character of a text (the server decodes it back to that character). */
export const percentEncodedFirst = (text: string): string => {
  const first = text.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0");
  return `%${first}${text.slice(1)}`;
};
