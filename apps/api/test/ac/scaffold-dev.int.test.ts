// Wave 0 acceptance test of the local run: the README quickstart commands exist as root scripts and `pnpm dev`,
// started from the repository root with a .env copied from .env.example (only the database URL and the two ports
// changed), brings up the API and the web app, which answer their health endpoints within 90 seconds and stop with
// the process tree on SIGTERM. The database is a throw-away database on the test server (TEST_DATABASE_URL, default
// postgres://app:app@127.0.0.1:55432/app_test); everything the test creates is removed in the finally block.
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";

/** The repository root: the nearest directory at or above this file that holds pnpm-workspace.yaml. */
function findRepoRoot(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  while (!existsSync(path.join(dir, "pnpm-workspace.yaml"))) {
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error("no pnpm-workspace.yaml above the test file");
    dir = parent;
  }
  return dir;
}

interface PgClient {
  connect(): Promise<void>;
  query(sql: string): Promise<unknown>;
  end(): Promise<void>;
}

const START_LIMIT_MS = 90_000;
const STOP_LIMIT_MS = 30_000;

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as net.AddressInfo;
      server.close(() => resolve(port));
    });
  });
}

function canConnect(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: "127.0.0.1" });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Polls a URL until it answers 200 with the JSON body or the deadline passes; returns the last observation. */
async function pollHealth(url: string, deadline: number): Promise<{ status: number; body: unknown; error?: string }> {
  let last: { status: number; body: unknown; error?: string } = { status: 0, body: null, error: "no answer yet" };
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(Math.max(1_000, Math.min(30_000, deadline - Date.now()))) });
      const text = await res.text();
      let body: unknown = text;
      try {
        body = JSON.parse(text);
      } catch {
        /* keep the text */
      }
      last = { status: res.status, body };
      if (res.status === 200) return last;
    } catch (error) {
      last = { status: 0, body: null, error: String(error) };
    }
    await wait(500);
  }
  return last;
}

interface ProcessRow {
  pid: number;
  ppid: number;
  state: string;
  command: string;
}

function processTable(): ProcessRow[] {
  const out = execFileSync("ps", ["-eo", "pid=,ppid=,stat=,args="], { encoding: "utf8" });
  const rows: ProcessRow[] = [];
  for (const line of out.split("\n")) {
    const match = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line);
    if (match) rows.push({ pid: Number(match[1]), ppid: Number(match[2]), state: match[3] as string, command: match[4] as string });
  }
  return rows;
}

/** The root and every live descendant of it right now (turbo puts its tasks in process groups of their own, so the tree is followed by parent pid). */
function treeOf(root: number): ProcessRow[] {
  const rows = processTable();
  const tree = new Map<number, ProcessRow>();
  const queue = [root];
  while (queue.length > 0) {
    const pid = queue.shift() as number;
    for (const row of rows) {
      if (row.ppid === pid && !tree.has(row.pid)) {
        tree.set(row.pid, row);
        queue.push(row.pid);
      }
    }
  }
  const self = rows.find((row) => row.pid === root);
  return [...(self ? [self] : []), ...tree.values()].filter((row) => !row.state.startsWith("Z"));
}

/** Those of the given pids that are still running (zombies do not count). */
function stillRunning(pids: Iterable<number>): ProcessRow[] {
  const wanted = new Set(pids);
  return processTable().filter((row) => wanted.has(row.pid) && !row.state.startsWith("Z"));
}

describe("AC-SCAF-5: local run from the README quickstart", () => {
  it("AC-SCAF-5: the quickstart commands are root scripts; pnpm dev answers both health endpoints within 90 s and stops on SIGTERM", async () => {
    const root = findRepoRoot();

    // 1. The README names the four quickstart commands and each pnpm one is a root script.
    const readme = readFileSync(path.join(root, "README.md"), "utf8");
    const quickstart = readme.slice(readme.indexOf("## Quickstart"), readme.indexOf("\n## ", readme.indexOf("## Quickstart") + 3));
    expect(quickstart.length, "README has a Quickstart section").toBeGreaterThan(20);
    for (const command of [
      "docker compose -f docker/compose.dev.yml up -d",
      "pnpm db:migrate",
      "pnpm db:seed",
      "pnpm dev",
    ]) {
      expect(quickstart, `README quickstart names "${command}"`).toContain(command);
    }
    const scripts = (JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as { scripts?: Record<string, string> })
      .scripts ?? {};
    for (const name of ["dev", "db:migrate", "db:seed"]) {
      expect(typeof scripts[name], `root script ${name}`).toBe("string");
      expect(scripts[name]?.trim(), `root script ${name} is not empty`).not.toBe("");
    }
    expect(existsSync(path.join(root, "docker/compose.dev.yml")), "docker/compose.dev.yml exists").toBe(true);

    // 2. A throw-away database, a .env from .env.example, two free ports.
    const require = createRequire(path.join(root, "apps/api/package.json"));
    const pg = require("pg") as { Client: new (config: { connectionString: string }) => PgClient };
    const adminUrl = process.env.TEST_DATABASE_URL?.trim() || "postgres://app:app@127.0.0.1:55432/app_test";
    const dbName = `scaf5_${process.pid}_${Date.now()}`;
    const dbUrl = new URL(adminUrl);
    dbUrl.pathname = `/${dbName}`;
    const apiPort = await freePort();
    let webPort = await freePort();
    while (webPort === apiPort) webPort = await freePort();

    const envPath = path.join(root, ".env");
    const backupPath = path.join(root, `.env.scaf5-backup-${process.pid}`);
    const hadEnv = existsSync(envPath);
    const admin = new pg.Client({ connectionString: adminUrl });
    let dev: ChildProcess | null = null;
    let output = "";
    let dbCreated = false;
    let wroteEnv = false;
    const known = new Map<number, ProcessRow>();

    try {
      await admin.connect();
      await admin.query(`create database "${dbName}"`);
      dbCreated = true;

      if (hadEnv) renameSync(envPath, backupPath);
      let env = readFileSync(path.join(root, ".env.example"), "utf8");
      for (const [key, value] of [
        ["DATABASE_URL", dbUrl.toString()],
        ["PORT", String(apiPort)],
        ["WEB_PORT", String(webPort)],
      ] as const) {
        const line = new RegExp(`^${key}=.*$`, "m");
        expect(line.test(env), `.env.example defines ${key}`).toBe(true);
        env = env.replace(line, `${key}=${value}`);
      }
      writeFileSync(envPath, env);
      wroteEnv = true;

      const cleanEnv = { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", CI: "1" };

      // 3. pnpm db:migrate (quickstart step), then pnpm dev.
      const migrate = spawn("pnpm", ["db:migrate"], { cwd: root, env: cleanEnv, stdio: ["ignore", "pipe", "pipe"] });
      let migrateOutput = "";
      migrate.stdout.on("data", (c: Buffer) => (migrateOutput += c.toString()));
      migrate.stderr.on("data", (c: Buffer) => (migrateOutput += c.toString()));
      const migrateCode = await new Promise<number | null>((resolve) => migrate.once("exit", (code) => resolve(code)));
      expect(migrateCode, `pnpm db:migrate: ${migrateOutput.slice(-500)}`).toBe(0);

      const startedAt = Date.now();
      dev = spawn("pnpm", ["dev"], { cwd: root, env: cleanEnv, stdio: ["ignore", "pipe", "pipe"], detached: true });
      dev.stdout?.on("data", (c: Buffer) => (output += c.toString()));
      dev.stderr?.on("data", (c: Buffer) => (output += c.toString()));
      const devPid = dev.pid as number;

      const deadline = startedAt + START_LIMIT_MS;
      const [api, web] = await Promise.all([
        pollHealth(`http://localhost:${apiPort}/health`, deadline),
        pollHealth(`http://localhost:${webPort}/healthz`, deadline),
      ]);
      const tail = () => output.slice(-1_500);
      expect(api.status, `GET /health on the api port within 90 s: ${JSON.stringify(api)}\n${tail()}`).toBe(200);
      expect((api.body as { status?: string }).status).toBe("ok");
      expect((api.body as { db?: string }).db).toBe("ok");
      expect(web.status, `GET /healthz on the web port within 90 s: ${JSON.stringify(web)}\n${tail()}`).toBe(200);
      expect((web.body as { status?: string }).status).toBe("ok");
      expect(Date.now() - startedAt).toBeLessThanOrEqual(START_LIMIT_MS);

      // 4. SIGTERM to `pnpm dev`: every process of its tree stops and both ports are released.
      for (const row of treeOf(devPid)) known.set(row.pid, row);
      expect(known.size, "the dev tree has processes").toBeGreaterThan(2);
      process.kill(devPid, "SIGTERM");
      const stopDeadline = Date.now() + STOP_LIMIT_MS;
      let survivors = stillRunning(known.keys());
      while (survivors.length > 0 && Date.now() < stopDeadline) {
        await wait(250);
        survivors = stillRunning(known.keys());
      }
      expect(
        survivors.map((row) => `${row.pid} ${row.command.slice(0, 100)}`),
        `every process of the dev tree is gone ${STOP_LIMIT_MS / 1000} s after SIGTERM`,
      ).toEqual([]);
      expect(await canConnect(apiPort), "api port released").toBe(false);
      expect(await canConnect(webPort), "web port released").toBe(false);
    } finally {
      if (dev?.pid) {
        for (const row of treeOf(dev.pid)) known.set(row.pid, row);
        for (const row of stillRunning(known.keys())) {
          try {
            process.kill(row.pid, "SIGKILL");
          } catch {
            /* already gone */
          }
        }
        try {
          process.kill(-dev.pid, "SIGKILL");
        } catch {
          /* the group is already gone */
        }
      }
      if (wroteEnv) rmSync(envPath, { force: true });
      if (hadEnv && existsSync(backupPath)) renameSync(backupPath, envPath);
      if (dbCreated) await admin.query(`drop database if exists "${dbName}" with (force)`).catch(() => undefined);
      await admin.end().catch(() => undefined);
    }
  }, 180_000);
});
