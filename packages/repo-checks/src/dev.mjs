// Launcher for `pnpm dev`: runs `turbo run dev` and makes sure the whole tree stops with this process.
//
// Why it exists: pnpm starts the root script through `sh -c`, and dash keeps itself in the middle. When pnpm receives
// SIGTERM it ends that shell, the signal never reaches turbo, and turbo (with all four watch tasks, each in a process
// group of its own) carries on as an orphan. Turbo stops its whole tree cleanly when it is signalled with SIGTERM.
//
// What the launcher does:
//  1. SIGINT, SIGTERM and SIGHUP all start a graceful stop. They are forwarded to turbo as SIGTERM: the turbo npm
//     wrapper (the process started here) treats SIGINT as a Windows-pipe/TTY-group matter and does nothing with it
//     when there is no terminal (pm2, Docker STOPSIGNAL SIGINT, CI cancel), while it forwards SIGTERM to native turbo.
//  2. A second signal while stopping, or turbo not stopping within the grace period, forces the stop: the launcher
//     SIGKILLs the whole tree below turbo (found by walking parent pids, because turbo gives every task a process
//     group of its own, so a group kill would miss them; `taskkill /T` on Windows) and exits with code 1.
//  3. If this process loses its parent (pnpm's intermediate shell was killed) it starts a graceful stop, once: the
//     watcher is cleared when any stop begins, so only a real second signal can force it. The check compares
//     process.ppid, which only changes on POSIX: on Windows it never fires, and it only covers the case where the
//     intermediate shell dies; a launcher whose own terminal or supervisor vanishes is out of its reach.
//  4. Exit code: turbo's own exit code, whether it ends by itself or after a requested stop (turbo exits 0 on a clean
//     SIGTERM stop, so a non-zero code during a stop is a real failure); 0 if turbo is ended by the SIGTERM of a
//     requested stop; 1 after a forced stop, when turbo dies of another signal, or cannot be started or signalled.
//
// Test seams (read only for that purpose, see dev.test.ts): NOMODESK_DEV_TURBO_BIN is a script run with node instead
// of turbo's wrapper (its arguments are still "run dev"), and NOMODESK_DEV_GRACE_MS overrides the grace period.
import { execFileSync, spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const turboBin =
  process.env.NOMODESK_DEV_TURBO_BIN || createRequire(path.join(root, "package.json")).resolve("turbo/bin/turbo");
const GRACE_MS = Number(process.env.NOMODESK_DEV_GRACE_MS) || 10_000;
const PARENT_POLL_MS = 500;

/** Every live descendant of `pid`, found by parent pid (POSIX). */
function descendants(pid) {
  const children = new Map();
  for (const line of execFileSync("ps", ["-eo", "pid=,ppid="], { encoding: "utf8" }).split("\n")) {
    const match = /^\s*(\d+)\s+(\d+)\s*$/.exec(line);
    if (!match) continue;
    const list = children.get(Number(match[2])) ?? [];
    list.push(Number(match[1]));
    children.set(Number(match[2]), list);
  }
  const found = [];
  const queue = [pid];
  while (queue.length > 0) {
    for (const next of children.get(queue.shift()) ?? []) {
      found.push(next);
      queue.push(next);
    }
  }
  return found;
}

/** SIGKILLs `pid` and everything below it. The tree is listed first, so nothing is missed once the parents die. */
function killTree(pid) {
  if (process.platform === "win32") {
    try {
      execFileSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore" });
    } catch {
      /* already gone */
    }
    return;
  }
  let victims = [pid];
  try {
    victims = [pid, ...descendants(pid)];
  } catch {
    /* ps unavailable: kill what we know */
  }
  for (const victim of victims.reverse()) {
    try {
      process.kill(victim, "SIGKILL");
    } catch {
      /* already gone */
    }
  }
}

const child = spawn(process.execPath, [turboBin, "run", "dev", ...process.argv.slice(2)], {
  cwd: root,
  stdio: "inherit",
});

let stopping = false;
let forced = false;
let killTimer = null;
let watcher = null;

function force() {
  if (forced) return;
  forced = true;
  if (killTimer) clearTimeout(killTimer);
  if (watcher) clearInterval(watcher);
  if (child.pid) killTree(child.pid);
  process.exit(1);
}

/** Starts a graceful stop. Called once by the parent-loss watcher (which ends itself here) or by each signal. */
function stop() {
  // Only a real second signal may arrive here while stopping: the watcher is cleared on the first call.
  if (watcher) clearInterval(watcher);
  watcher = null;
  if (stopping) {
    // A second request while turbo is still shutting down: give up waiting.
    console.error("dev: second stop request; killing the process tree");
    force();
    return;
  }
  stopping = true;
  if (child.exitCode !== null || child.signalCode !== null) return;
  try {
    child.kill("SIGTERM");
  } catch (error) {
    console.error(`dev: could not signal turbo (${error.message}); stopping it forcefully`);
    force();
    return;
  }
  killTimer = setTimeout(() => {
    console.error(`dev: turbo did not stop within ${GRACE_MS} ms; killing the process tree`);
    force();
  }, GRACE_MS);
}

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, stop);

const parent = process.ppid;
watcher = setInterval(() => {
  if (!stopping && process.ppid !== parent) stop();
}, PARENT_POLL_MS);

child.on("error", (error) => {
  if (child.pid === undefined) {
    console.error(`dev: could not start turbo: ${error.message}`);
    process.exit(1);
  }
  // The process exists but a signal (or message) to it failed: do not leave it running unsupervised.
  console.error(`dev: error talking to turbo: ${error.message}; stopping it forcefully`);
  force();
});

child.on("exit", (code, signal) => {
  if (watcher) clearInterval(watcher);
  if (killTimer) clearTimeout(killTimer);
  if (forced) return;
  // turbo 2.11 exits 0 after a clean SIGTERM stop (even when its tasks exit non-zero on the way down) and with the
  // failing task's code when a task crashes, so its code is passed on as is, during a requested stop too.
  if (code !== null) process.exit(code);
  // Ended by a signal: clean only if it is the SIGTERM this launcher sent for a requested stop.
  process.exit(stopping && signal === "SIGTERM" ? 0 : 1);
});
