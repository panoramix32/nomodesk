// Starts the built standalone web server, the artefact that ships (docker/Dockerfile.web copies the same two folders).
// `next build` must have run. Static files and public/ are copied next to server.js, as the Dockerfile does.
import { cpSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const web = join(root, "apps", "web");
const standalone = join(web, ".next", "standalone", "apps", "web");
const serverJs = join(standalone, "server.js");

if (!existsSync(serverJs)) {
  console.error("e2e: apps/web/.next/standalone is missing; run `pnpm --filter @nomodesk/web build` first");
  process.exit(1);
}
cpSync(join(web, ".next", "static"), join(standalone, ".next", "static"), { recursive: true, force: true });
if (existsSync(join(web, "public")))
  cpSync(join(web, "public"), join(standalone, "public"), { recursive: true, force: true });

await import(pathToFileURL(serverJs).href);
