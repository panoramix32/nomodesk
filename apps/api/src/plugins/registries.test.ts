// Module autoload, the job registry and the health registry, without a database or pg-boss.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyBaseLogger } from "fastify";
import { afterAll, describe, expect, it, vi } from "vitest";
import { bossOptions, createJobRegistry, type BossFactory } from "./jobs.js";
import { createHealthRegistry } from "./health.js";
import { findModuleRouteFiles } from "./modules.js";
import { MODULES_DIR as MODULES_DIR_FOR_TESTS } from "../app.js";
import { loadConfig } from "../config/env.js";

const silent = { info: vi.fn(), error: vi.fn(), debug: vi.fn(), warn: vi.fn() } as unknown as FastifyBaseLogger;

describe("findModuleRouteFiles", () => {
  const dir = mkdtempSync(join(tmpdir(), "nomodesk-modules-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("loads only routes.ts / routes.js one level down, never tests", () => {
    for (const name of ["b", "a", "c", "d"]) mkdirSync(join(dir, name));
    writeFileSync(join(dir, "a", "routes.js"), "");
    writeFileSync(join(dir, "a", "routes.test.js"), "");
    writeFileSync(join(dir, "a", "service.js"), "");
    writeFileSync(join(dir, "b", "routes.ts"), "");
    writeFileSync(join(dir, "c", "routes.test.ts"), "");
    writeFileSync(join(dir, "c", "routes.int.test.js"), "");
    mkdirSync(join(dir, "d", "nested"));
    writeFileSync(join(dir, "d", "nested", "routes.js"), "");
    writeFileSync(join(dir, "routes.js"), "");
    expect(findModuleRouteFiles(dir)).toEqual([join(dir, "a", "routes.js"), join(dir, "b", "routes.ts")]);
  });

  it("finds the system module in the source tree", () => {
    expect(findModuleRouteFiles(MODULES_DIR_FOR_TESTS).map((f) => f.split(/[\\/]/).slice(-2).join("/"))).toContain(
      "system/routes.ts",
    );
  });

  it("returns nothing for a missing directory", () => {
    expect(findModuleRouteFiles(join(dir, "missing"))).toEqual([]);
  });
});

function fakeBoss() {
  const calls: string[] = [];
  const workers = new Map<string, () => Promise<void>>();
  const boss = {
    on: vi.fn(),
    start: vi.fn(async () => {
      calls.push("start");
      return boss;
    }),
    stop: vi.fn(async () => {
      calls.push("stop");
    }),
    createQueue: vi.fn(async (name: string) => {
      calls.push(`queue:${name}`);
    }),
    schedule: vi.fn(async (name: string, cron: string, _data: unknown, options: { tz?: string }) => {
      calls.push(`schedule:${name}:${cron}:${options.tz}`);
    }),
    work: vi.fn(async (name: string, handler: () => Promise<void>) => {
      workers.set(name, handler);
      return name;
    }),
  };
  return { boss, calls, workers, factory: (() => boss) as unknown as BossFactory };
}

describe("job registry", () => {
  it("schedules every registered job in Europe/Athens on start and stops on close", async () => {
    const { calls, workers, factory } = fakeBoss();
    const jobs = createJobRegistry(factory, silent);
    const handler = vi.fn(async () => {});
    jobs.register("audit.retention", "10 3 * * *", handler);
    expect(jobs.started).toBe(false);
    await jobs.start();
    expect(calls).toEqual(["start", "queue:audit.retention", "schedule:audit.retention:10 3 * * *:Europe/Athens"]);
    await workers.get("audit.retention")?.();
    expect(handler).toHaveBeenCalledOnce();
    expect(() => jobs.register("late", "* * * * *", handler)).toThrow(/after the scheduler started/);
    await jobs.stop();
    expect(calls.at(-1)).toBe("stop");
    expect(jobs.started).toBe(false);
  });

  it("rejects a duplicate name and a malformed cron", () => {
    const jobs = createJobRegistry(fakeBoss().factory, silent);
    jobs.register("auth.cleanup", "20 3 * * *", async () => {});
    expect(() => jobs.register("auth.cleanup", "20 3 * * *", async () => {})).toThrow(/already/);
    expect(() => jobs.register("x", "daily", async () => {})).toThrow(/cron/);
    expect(jobs.list().map((j) => j.name)).toEqual(["auth.cleanup"]);
  });

  it("rethrows a failing handler so pg-boss records the failure", async () => {
    const { workers, factory } = fakeBoss();
    const jobs = createJobRegistry(factory, silent);
    jobs.register("boom", "* * * * *", async () => {
      throw new Error("job failed (test)");
    });
    await jobs.start();
    await expect(workers.get("boom")?.()).rejects.toThrow("job failed (test)");
  });

  it("connects with DATABASE_URL or the PG* parts, never a URL built from the password", () => {
    expect(bossOptions(loadConfig({ NODE_ENV: "test", DATABASE_URL: "postgres://a:b@h:1/d" }))).toMatchObject({
      connectionString: "postgres://a:b@h:1/d",
    });
    const parts = bossOptions(loadConfig({ NODE_ENV: "test", DATABASE_URL: "", PGHOST: "db", PGPASSWORD: "p@ss:/#" }));
    expect(parts).toMatchObject({ host: "db", password: "p@ss:/#" });
    expect(parts).not.toHaveProperty("connectionString");
  });
});

describe("health registry", () => {
  it("is ok when every check is ok or off and degraded on error, throw or timeout", async () => {
    const health = createHealthRegistry(50);
    health.register("db", async () => "ok");
    health.register("storage", async () => "off");
    expect(await health.run()).toEqual({ status: "ok", checks: { db: "ok", storage: "off" } });
    health.register("slow", () => new Promise(() => {}));
    health.register("broken", async () => {
      throw new Error("down");
    });
    expect(await health.run()).toEqual({
      status: "degraded",
      checks: { db: "ok", storage: "off", slow: "error", broken: "error" },
    });
  });

  it("refuses duplicate and reserved names", () => {
    const health = createHealthRegistry();
    health.register("db", async () => "ok");
    expect(() => health.register("db", async () => "ok")).toThrow();
    expect(() => health.register("status", async () => "ok")).toThrow();
  });
});
