// The `pnpm dev` launcher (dev.mjs) against a fake turbo: a script written to a temp dir that starts a detached
// grandchild in a process group of its own (like a turbo task) and reports both pids in a file. No terminal is
// attached, so these runs cover what pm2, Docker and CI do rather than what Ctrl-C does.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

const launcher = path.join(path.dirname(fileURLToPath(import.meta.url)), "dev.mjs");
const tmp = mkdtempSync(path.join(os.tmpdir(), "dev-launcher-"));
const strays = new Set<number>();
afterAll(() => {
  for (const pid of strays) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      /* already gone */
    }
  }
  rmSync(tmp, { recursive: true, force: true });
});

// FAKE_MODE: "polite" stops on SIGTERM and ignores SIGINT (the turbo wrapper without a terminal);
// "die" exits with code 3 on its own; "stubborn" ignores SIGINT and SIGTERM.
const fakeTurbo = `
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
const mode = process.env.FAKE_MODE;
const task = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { detached: true, stdio: "ignore" });
const stopTask = () => { try { process.kill(task.pid, "SIGKILL"); } catch {} };
process.on("SIGINT", () => {});
if (mode === "polite") process.on("SIGTERM", () => { stopTask(); process.exit(0); });
else process.on("SIGTERM", () => {});
writeFileSync(process.env.FAKE_READY, JSON.stringify({ turbo: process.pid, task: task.pid, args: process.argv.slice(2) }));
if (mode === "die") setTimeout(() => { stopTask(); process.exit(3); }, 300);
else setInterval(() => {}, 1000);
`;
const fakePath = path.join(tmp, "fake-turbo.mjs");
writeFileSync(fakePath, fakeTurbo);

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function until(condition: () => boolean, limitMs: number): Promise<boolean> {
  const deadline = Date.now() + limitMs;
  while (Date.now() < deadline) {
    if (condition()) return true;
    await wait(50);
  }
  return condition();
}

function alive(pid: number): boolean {
  try {
    const state = execFileSync("ps", ["-o", "stat=", "-p", String(pid)], { encoding: "utf8" }).trim();
    return state !== "" && !state.startsWith("Z");
  } catch {
    return false;
  }
}

interface Run {
  pids: { launcher: number; turbo: number; task: number; args: string[] };
  exit: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
  signal(name: NodeJS.Signals): void;
}

let counter = 0;
async function start(mode: string, grace = 10_000): Promise<Run> {
  const ready = path.join(tmp, `ready-${++counter}.json`);
  const child = spawn(process.execPath, [launcher], {
    env: {
      PATH: process.env.PATH ?? "",
      FAKE_MODE: mode,
      FAKE_READY: ready,
      NOMODESK_DEV_TURBO_BIN: fakePath,
      NOMODESK_DEV_GRACE_MS: String(grace),
    },
    stdio: "ignore",
  });
  const launcherPid = child.pid as number;
  strays.add(launcherPid);
  const exit = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) =>
    child.once("exit", (code, signal) => resolve({ code, signal })),
  );
  expect(await until(() => existsSync(ready), 10_000), "the fake turbo reports its pids").toBe(true);
  const reported = JSON.parse(readFileSync(ready, "utf8")) as { turbo: number; task: number; args: string[] };
  strays.add(reported.turbo);
  strays.add(reported.task);
  return {
    pids: { launcher: launcherPid, ...reported },
    exit,
    signal: (name) => process.kill(launcherPid, name),
  };
}

async function expectAllGone(run: Run): Promise<void> {
  const { launcher: l, turbo, task } = run.pids;
  expect(await until(() => ![l, turbo, task].some(alive), 5_000), "launcher, turbo and its task are all gone").toBe(
    true,
  );
}

describe("dev launcher", () => {
  it("passes `run dev` to turbo", async () => {
    const run = await start("polite");
    expect(run.pids.args).toEqual(["run", "dev"]);
    run.signal("SIGTERM");
    await run.exit;
  });

  it("stops the whole tree on SIGTERM and exits 0", async () => {
    const run = await start("polite");
    run.signal("SIGTERM");
    expect(await run.exit).toEqual({ code: 0, signal: null });
    await expectAllGone(run);
  });

  it("stops the whole tree on SIGINT without a terminal and exits 0", async () => {
    const run = await start("polite");
    run.signal("SIGINT");
    expect(await run.exit).toEqual({ code: 0, signal: null });
    await expectAllGone(run);
  });

  it("propagates the exit code when turbo ends first", async () => {
    const run = await start("die");
    expect(await run.exit).toEqual({ code: 3, signal: null });
    await expectAllGone(run);
  });

  it("force-kills a turbo that ignores SIGTERM, tasks included, and exits non-zero", async () => {
    const run = await start("stubborn", 600);
    run.signal("SIGTERM");
    const result = await run.exit;
    expect(result.signal).toBeNull();
    expect(result.code).toBe(1);
    await expectAllGone(run);
  });

  it("force-kills immediately on a second signal during the grace period", async () => {
    const run = await start("stubborn", 60_000);
    run.signal("SIGINT");
    await wait(200);
    expect(alive(run.pids.turbo), "still waiting for turbo after the first signal").toBe(true);
    run.signal("SIGTERM");
    expect(await run.exit).toEqual({ code: 1, signal: null });
    await expectAllGone(run);
  });
});
