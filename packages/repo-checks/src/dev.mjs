// Launcher for `pnpm dev`: runs `turbo run dev` and makes sure it stops with this process.
//
// Why it exists: pnpm starts the root script through `sh -c`, and dash keeps itself in the middle. When pnpm receives
// SIGTERM it ends that shell, the signal never reaches turbo, and turbo (with all four watch tasks, each in a process
// group of its own) carries on as an orphan. Turbo itself stops its whole tree cleanly when it is signalled, so this
// launcher only has to (1) forward SIGINT/SIGTERM/SIGHUP to turbo, (2) notice that its own parent has gone away and
// treat that like SIGTERM, and (3) escalate to SIGKILL if turbo does not stop in time.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const turboBin = createRequire(path.join(root, "package.json")).resolve("turbo/bin/turbo");
const GRACE_MS = 10_000;
const PARENT_POLL_MS = 500;

const child = spawn(process.execPath, [turboBin, "run", "dev", ...process.argv.slice(2)], {
  cwd: root,
  stdio: "inherit",
});

let stopping = false;
let killTimer = null;

function stop(signal) {
  if (stopping) return;
  stopping = true;
  if (child.exitCode === null && child.signalCode === null) {
    child.kill(signal);
    killTimer = setTimeout(() => child.kill("SIGKILL"), GRACE_MS);
  }
}

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => stop(signal));

// The parent (pnpm's shell) is gone when this process has been re-parented.
const parent = process.ppid;
const watcher = setInterval(() => {
  if (process.ppid !== parent) stop("SIGTERM");
}, PARENT_POLL_MS);

child.on("error", (error) => {
  console.error(`dev: could not start turbo: ${error.message}`);
  process.exit(1);
});

child.on("exit", (code, signal) => {
  clearInterval(watcher);
  if (killTimer) clearTimeout(killTimer);
  process.exit(code ?? (signal && !stopping ? 1 : 0));
});
