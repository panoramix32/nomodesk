// Wave 0 acceptance tests of the API security controls: production boot refusals, Origin check, log redaction and
// the JSON body limit. Boot refusals run the real server entry point in a child process, so "the server does not
// listen" is observed rather than assumed.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { defineRoute } from "../../src/lib/route.js";
import { captureLogs, createTestApp, type TestApp } from "../helpers/index.js";

const apiDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const repoRoot = path.resolve(apiDir, "../..");

const apps: TestApp[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

function mediaType(header: unknown): string {
  return String(header ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
}

const echoRoute = {
  method: "POST",
  path: "/__ac/echo",
  auth: "public",
  response: z.object({ ok: z.boolean() }),
  status: 200,
  responseKind: "json",
} as const;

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

interface BootResult {
  exitCode: number | null;
  output: string;
  listened: boolean;
}

/** Starts the real server entry point with exactly this environment; resolves when it exits or after `listenWaitMs`. */
async function boot(env: Record<string, string>, port: number): Promise<BootResult> {
  const child = spawn(process.execPath, ["--conditions=@nomodesk/source", "--import", "tsx", "src/server.ts"], {
    cwd: apiDir,
    env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
  child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
  const exited = new Promise<number | null>((resolve) => child.once("exit", (code) => resolve(code)));

  let listened = false;
  let exitCode: number | null | undefined;
  const deadline = Date.now() + 25_000;
  while (exitCode === undefined && Date.now() < deadline) {
    const state = await Promise.race([
      exited,
      new Promise<"poll">((resolve) => setTimeout(() => resolve("poll"), 150)),
    ]);
    if (state !== "poll") {
      exitCode = state;
      break;
    }
    if (await canConnect(port)) {
      listened = true;
      break;
    }
  }
  if (exitCode === undefined) {
    child.kill("SIGTERM");
    exitCode = await Promise.race([
      exited,
      new Promise<null>((resolve) =>
        setTimeout(() => {
          child.kill("SIGKILL");
          resolve(null);
        }, 10_000),
      ),
    ]);
  }
  return { exitCode: listened ? null : exitCode, output, listened: listened || (await canConnect(port)) };
}

const exampleSecret = /^AUTH_SECRET=(.*)$/m.exec(readFileSync(path.join(repoRoot, ".env.example"), "utf8"))?.[1] ?? "";

describe("AC-SEC-1: production boot refuses unsafe settings", () => {
  it("AC-SEC-1: each unsafe setting stops the boot with an error naming the variable and nothing listens", async () => {
    const port = await freePort();
    const safe: Record<string, string> = {
      NODE_ENV: "production",
      HOST: "127.0.0.1",
      PORT: String(port),
      DATABASE_URL: "postgres://app:app@127.0.0.1:1/unreachable_test_db",
      AUTH_SECRET: "kf8q-fake-test-secret-for-boot-checks-0123456789",
      PUBLIC_WEB_URL: "https://app.example.org",
      PUBLIC_API_URL: "https://api.example.org",
      CORS_ORIGINS: "https://app.example.org",
      STORAGE_DRIVER: "off",
      LOG_LEVEL: "error",
    };
    expect(exampleSecret.length, ".env.example carries an AUTH_SECRET").toBeGreaterThan(0);

    // Control: with every setting safe the very same entry point does listen, so the refusals below are caused by
    // the one setting that differs.
    const control = await boot(safe, port);
    expect(control.listened, `control boot listens (output: ${control.output.slice(0, 300)})`).toBe(true);

    const without = (name: string): Record<string, string> => {
      const copy = { ...safe };
      delete copy[name];
      return copy;
    };
    const cases: Array<{ variable: string; env: Record<string, string> }> = [
      { variable: "AUTH_SECRET", env: without("AUTH_SECRET") },
      { variable: "AUTH_SECRET", env: { ...safe, AUTH_SECRET: "x".repeat(31) } },
      { variable: "AUTH_SECRET", env: { ...safe, AUTH_SECRET: exampleSecret } },
      { variable: "FIXED_NOW", env: { ...safe, FIXED_NOW: "2026-12-14T09:00:00+02:00" } },
      { variable: "STORAGE_DRIVER", env: { ...safe, STORAGE_DRIVER: "fs" } },
    ];
    for (const { variable, env } of cases) {
      const label = `${variable} / ${JSON.stringify(env[variable] ?? "(missing)").slice(0, 30)}`;
      const result = await boot(env, port);
      expect(result.listened, `${label}: does not listen`).toBe(false);
      expect(result.exitCode, `${label}: exits with a failure code`).toBeGreaterThan(0);
      expect(result.output, `${label}: names the variable`).toContain(variable);
    }
  }, 120_000);
});

describe("AC-SEC-2: Origin check on state-changing requests", () => {
  it("AC-SEC-2: a foreign Origin and a cookie without Origin get 403; no cookie and no Origin, or the allowed Origin, reach the handler", async () => {
    const app = await createTestApp({ config: { CORS_ORIGINS: ["http://localhost:3000"] } });
    apps.push(app);
    let handlerRuns = 0;
    defineRoute(app, echoRoute, async () => {
      handlerRuns += 1;
      return { ok: true };
    });

    const cases: Array<{ name: string; headers: Record<string, string>; status: number; runs: number }> = [
      { name: "foreign origin", headers: { origin: "https://evil.example" }, status: 403, runs: 0 },
      { name: "cookie without origin", headers: { cookie: "session=cookie-test-value" }, status: 403, runs: 0 },
      { name: "neither cookie nor origin", headers: {}, status: 200, runs: 1 },
      { name: "allowed origin", headers: { origin: "http://localhost:3000" }, status: 200, runs: 1 },
    ];
    for (const c of cases) {
      const before = handlerRuns;
      const res = await app.inject({ method: "POST", url: "/__ac/echo", headers: c.headers, payload: {} });
      expect(res.statusCode, `${c.name}: status`).toBe(c.status);
      expect(handlerRuns - before, `${c.name}: handler runs`).toBe(c.runs);
    }
  });
});

describe("AC-SEC-3: logs carry no credentials", () => {
  it("AC-SEC-3: no log line contains the cookie value or the password of requests, including failing ones", async () => {
    const logs = captureLogs();
    const app = await createTestApp({
      logStream: logs.stream,
      config: { LOG_LEVEL: "trace", CORS_ORIGINS: ["http://localhost:3000"] },
    });
    apps.push(app);
    const cookieValue = "cookie-test-value-7731";
    const passwordValue = "correct-horse-test-value";

    defineRoute(app, echoRoute, async () => ({ ok: true }));
    defineRoute(
      app,
      {
        ...echoRoute,
        path: "/__ac/strict",
        body: z.strictObject({ name: z.string() }),
      },
      async () => ({ ok: true }),
    );
    defineRoute(app, { ...echoRoute, path: "/__ac/explode" }, async () => {
      throw new Error("boom");
    });
    app.route({ method: "POST", url: "/__ac/unmarked", handler: async () => ({}) });

    const headers = { origin: "http://localhost:3000", cookie: `nomodesk_session=${cookieValue}` };
    const payload = { password: passwordValue };
    const statuses: number[] = [];
    for (const url of ["/__ac/echo", "/__ac/strict", "/__ac/explode", "/__ac/unmarked", "/__ac/missing"]) {
      statuses.push((await app.inject({ method: "POST", url, headers, payload })).statusCode);
    }
    expect(statuses).toEqual([200, 400, 500, 401, 404]);

    expect(logs.lines().length, "something was logged").toBeGreaterThan(0);
    const text = logs.text();
    expect(text).not.toContain(cookieValue);
    expect(text).not.toContain(passwordValue);
  });
});

describe("AC-SEC-5: JSON body limit", () => {
  it("AC-SEC-5: a JSON body of 1 MB plus 1 byte answers 413 problem+json; a small body is accepted", async () => {
    const app = await createTestApp();
    apps.push(app);
    defineRoute(app, echoRoute, async () => ({ ok: true }));

    const oneMegabyte = 1024 * 1024;
    const wrapperBytes = Buffer.byteLength('{"data":""}');
    const payload = `{"data":"${"a".repeat(oneMegabyte + 1 - wrapperBytes)}"}`;
    expect(Buffer.byteLength(payload)).toBe(oneMegabyte + 1);

    const res = await app.inject({
      method: "POST",
      url: "/__ac/echo",
      headers: { "content-type": "application/json" },
      payload,
    });
    expect(res.statusCode).toBe(413);
    expect(mediaType(res.headers["content-type"])).toBe("application/problem+json");
    expect(typeof res.json().requestId).toBe("string");

    const small = await app.inject({ method: "POST", url: "/__ac/echo", payload: { data: "a".repeat(1000) } });
    expect(small.statusCode).toBe(200);
  });
});
