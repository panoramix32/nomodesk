// Runs an operator command of the API (`src/seed.ts`, `src/cli/set-password.ts`) in a child process with exactly the
// environment given, as the container would: password on standard input, nothing on the command line.
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sql } from "./office.js";
import { dataTables, testSchema } from "../../setup/pg.js";

const apiDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

export interface CliResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  output: string;
}

export const CLI_AUTH_SECRET = "kf8q-fake-test-secret-for-boot-checks-0123456789";

/** The environment of a command run: the worker schema's DATABASE_URL, the reference clock, nothing inherited else. */
export function cliEnv(extra: Record<string, string | undefined> = {}): Record<string, string> {
  const env: Record<string, string> = {
    PATH: process.env.PATH ?? "",
    HOME: process.env.HOME ?? "",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    DATABASE_URL: process.env.DATABASE_URL ?? "",
    AUTH_SECRET: CLI_AUTH_SECRET,
    FIXED_NOW: "2026-12-14T09:00:00+02:00",
  };
  for (const [key, value] of Object.entries(extra)) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
  return env;
}

export function runCli(
  script: string,
  args: string[],
  env: Record<string, string>,
  stdin = "",
  timeoutMs = 90_000,
): Promise<CliResult> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["--conditions=@nomodesk/source", "--import", "tsx", script, ...args], {
      cwd: apiDir,
      env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.stdin.on("error", () => {});
    child.stdin.end(stdin);
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.once("close", (exitCode) => {
      clearTimeout(timer);
      resolve({ exitCode, stdout, stderr, output: `${stdout}\n${stderr}` });
    });
  });
}

/** Row counts of every data table of the worker schema, by table name. */
export async function tableCounts(): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const table of await dataTables(testSchema())) {
    const rows = await sql<{ n: string }>(`select count(*)::text as n from "${table}"`);
    counts[table] = Number(rows[0]?.n ?? 0);
  }
  return counts;
}
