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
// "die" exits with code 3 on its own; "stubborn" ignores SIGINT and SIGTERM;
// "slow" needs FAKE_SLOW_MS to stop after SIGTERM, then writes FAKE_MARKER and exits 0;
// "fail-on-stop" exits with code 5 on SIGTERM (a task crash that races with the stop).
const fakeTurbo = `
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
const mode = process.env.FAKE_MODE;
const task = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { detached: true, stdio: "ignore" });
const stopTask = () => { try { process.kill(task.pid, "SIGKILL"); } catch {} };
process.on("SIGINT", () => {});
if (mode === "polite") process.on("SIGTERM", () => { stopTask(); process.exit(0); });
else if (mode === "slow") process.once("SIGTERM", () => {
  process.on("SIGTERM", () => {});
  setTimeout(() => { writeFileSync(process.env.FAKE_MARKER, "graceful"); stopTask(); process.exit(0); }, Number(process.env.FAKE_SLOW_MS));
});
else if (mode === "fail-on-stop") process.on("SIGTERM", () => { stopTask(); process.exit(5); });
else process.on("SIGTERM", () => {});
writeFileSync(
  process.env.FAKE_READY,
  JSON.stringify({ turbo: process.pid, task: task.pid, parent: process.ppid, args: process.argv.slice(2) }),
);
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

interface Reported {
  turbo: number;
  task: number;
  parent: number;
  args: string[];
}

interface Run {
  pids: { launcher: number; turbo: number; task: number; args: string[] };
  exit: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
  signal(name: NodeJS.Signals): void;
}

let counter = 0;

function fakeEnv(mode: string, grace: number, ready: string, extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH ?? "",
    FAKE_MODE: mode,
    FAKE_READY: ready,
    NOMODESK_DEV_TURBO_BIN: fakePath,
    NOMODESK_DEV_GRACE_MS: String(grace),
    ...extra,
  };
}

async function readReported(ready: string): Promise<Reported> {
  expect(await until(() => existsSync(ready), 10_000), "the fake turbo reports its pids").toBe(true);
  const reported = JSON.parse(readFileSync(ready, "utf8")) as Reported;
  strays.add(reported.turbo);
  strays.add(reported.task);
  return reported;
}

async function start(mode: string, grace = 10_000): Promise<Run> {
  const ready = path.join(tmp, `ready-${++counter}.json`);
  const child = spawn(process.execPath, [launcher], { env: fakeEnv(mode, grace, ready), stdio: "ignore" });
  const launcherPid = child.pid as number;
  strays.add(launcherPid);
  const exit = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) =>
    child.once("exit", (code, signal) => resolve({ code, signal })),
  );
  const { turbo, task, args } = await readReported(ready);
  return {
    pids: { launcher: launcherPid, turbo, task, args },
    exit,
    signal: (name) => process.kill(launcherPid, name),
  };
}

/**
 * Starts the launcher below an intermediate `sh -c` that stays in the middle (like pnpm's script shell), with the
 * launcher's stderr in a file. Killing the shell is what makes the launcher's parent pid change.
 */
async function startBelowShell(mode: string, extra: Record<string, string>, grace = 10_000) {
  const id = ++counter;
  const ready = path.join(tmp, `ready-${id}.json`);
  const stderrFile = path.join(tmp, `stderr-${id}.txt`);
  const shell = spawn("sh", ["-c", '"$0" "$1" 2>"$2"; :', process.execPath, launcher, stderrFile], {
    env: fakeEnv(mode, grace, ready, extra),
    stdio: "ignore",
  });
  const shellPid = shell.pid as number;
  strays.add(shellPid);
  const reported = await readReported(ready);
  strays.add(reported.parent);
  return { shellPid, launcherPid: reported.parent, reported, stderrFile };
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

  it("keeps turbo's non-zero exit code when it fails while a requested stop is under way", async () => {
    const run = await start("fail-on-stop");
    run.signal("SIGTERM");
    expect(await run.exit).toEqual({ code: 5, signal: null });
    await expectAllGone(run);
  });

  it("lets a slow graceful stop finish after losing its parent shell instead of forcing it", async () => {
    const marker = path.join(tmp, "graceful-marker.txt");
    const { shellPid, launcherPid, reported, stderrFile } = await startBelowShell("slow", {
      FAKE_MARKER: marker,
      FAKE_SLOW_MS: "2000",
    });
    expect(launcherPid, "the shell stays between the test and the launcher").not.toBe(shellPid);
    process.kill(shellPid, "SIGKILL");

    // The watcher notices within one 500 ms poll and asks turbo to stop; the fake needs 2 s for that. Three poll
    // periods after the shell died, nothing may have been killed yet.
    await wait(1_500);
    expect(alive(reported.turbo), "turbo is still shutting down gracefully 1.5 s after the shell died").toBe(true);
    expect(alive(launcherPid), "the launcher is still waiting for turbo").toBe(true);

    expect(await until(() => existsSync(marker), 5_000), "turbo finished its graceful stop").toBe(true);
    expect(
      await until(() => ![launcherPid, reported.turbo, reported.task].some(alive), 5_000),
      "launcher, turbo and its task are all gone",
    ).toBe(true);
    expect(readFileSync(stderrFile, "utf8"), "the launcher did not force the stop").not.toMatch(/forc|kill/i);
  });
});
