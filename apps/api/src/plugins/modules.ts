// Module autoload: every `src/modules/<name>/routes.ts` (`dist/modules/<name>/routes.js` when built) default-exports
// a Fastify plugin and is registered in name order; no registry file is edited when a module is added. Only a file
// named exactly `routes.ts` or `routes.js` one level down is loaded: tests (`*.test.ts`, `*.test.js` compiled into
// dist), services, repos and nested folders never are.
//
// The import is done here rather than by @fastify/autoload: its dynamic import() runs inside node_modules, where vitest
// does not transform TypeScript or apply the "@nomodesk/source" condition, so modules loaded that way would run
// outside the test's module graph.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { FastifyInstance, FastifyPluginAsync, FastifyPluginCallback } from "fastify";

export const ROUTE_FILES = ["routes.ts", "routes.js"] as const;

/** The routes file of each module directory, sorted by module name. */
export function findModuleRouteFiles(modulesDir: string): string[] {
  if (!existsSync(modulesDir)) return [];
  const files: string[] = [];
  const dirs = readdirSync(modulesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  for (const dir of dirs) {
    const file = ROUTE_FILES.map((name) => join(modulesDir, dir, name)).find((path) => existsSync(path));
    if (file) files.push(file);
  }
  return files;
}

export async function loadModules(app: FastifyInstance, modulesDir: string): Promise<string[]> {
  const files = findModuleRouteFiles(modulesDir);
  for (const file of files) {
    const mod = (await import(pathToFileURL(file).href)) as { default?: unknown };
    if (typeof mod.default !== "function") {
      throw new Error(`${file} must default-export a Fastify plugin`);
    }
    await app.register(mod.default as FastifyPluginAsync | FastifyPluginCallback);
  }
  return files;
}
