// Starts the API for e2e: migrates the test database, seeds it (when the seed exists), then runs the server from source.
// Playwright starts web servers before its global setup, so the database preparation lives here.
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const apiDir = join(root, "apps", "api");
const nodeArgs = ["--conditions=@nomodesk/source", "--import", "tsx"];

function run(script, args = []) {
  const result = spawnSync(process.execPath, [...nodeArgs, script, ...args], {
    cwd: apiDir,
    stdio: "inherit",
    env: process.env,
  });
  if (result.status !== 0) {
    console.error(`e2e: ${script} failed with status ${result.status}`);
    process.exit(result.status ?? 1);
  }
}

run("src/migrate.ts");
if (existsSync(join(apiDir, "src", "seed.ts"))) run("src/seed.ts", ["--reset"]);
else console.warn("e2e: apps/api/src/seed.ts does not exist yet; starting without seed data");

const server = spawn(process.execPath, [...nodeArgs, "src/server.ts"], {
  cwd: apiDir,
  stdio: "inherit",
  env: process.env,
});
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => server.kill(signal));
server.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
