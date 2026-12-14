// Helpers for repository-level checks: locate the checkout, read its manifests and its env example. Pure Node, no
// network. The checkout is found by walking up to pnpm-workspace.yaml, so a builder worktree checks its own files.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

export interface PackageJson {
  name?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

export interface WorkspacePackage {
  /** Directory relative to the repository root, with forward slashes (e.g. "apps/api"). */
  dir: string;
  manifest: PackageJson;
}

const here = path.dirname(fileURLToPath(import.meta.url));

/** The nearest directory at or above `start` that holds pnpm-workspace.yaml. */
export function findRepoRoot(start: string = here): string {
  let dir = path.resolve(start);
  for (;;) {
    if (existsSync(path.join(dir, "pnpm-workspace.yaml"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error(`no pnpm-workspace.yaml at or above ${start}`);
    dir = parent;
  }
}

export function readText(root: string, relative: string): string {
  return readFileSync(path.join(root, relative), "utf8");
}

export function readJson<T = unknown>(root: string, relative: string): T {
  return JSON.parse(readText(root, relative)) as T;
}

/** Root package.json scripts. */
export function rootScripts(root: string = findRepoRoot()): Record<string, string> {
  return readJson<PackageJson>(root, "package.json").scripts ?? {};
}

/**
 * Workspace packages listed in pnpm-workspace.yaml. Supports the two pattern forms this repository uses: a directory
 * ("e2e") and every child of a directory ("apps/*"). Directories without a package.json are not packages.
 */
export function workspacePackages(root: string = findRepoRoot()): WorkspacePackage[] {
  const config = parse(readText(root, "pnpm-workspace.yaml")) as { packages?: string[] } | null;
  const dirs: string[] = [];
  for (const pattern of config?.packages ?? []) {
    if (pattern.endsWith("/*")) {
      const parent = pattern.slice(0, -2);
      const abs = path.join(root, parent);
      if (!existsSync(abs)) continue;
      for (const entry of readdirSync(abs, { withFileTypes: true })) {
        if (entry.isDirectory()) dirs.push(`${parent}/${entry.name}`);
      }
    } else if (!pattern.includes("*")) {
      dirs.push(pattern);
    } else {
      throw new Error(`unsupported workspace pattern "${pattern}"`);
    }
  }
  return dirs
    .filter((dir) => existsSync(path.join(root, dir, "package.json")))
    .sort()
    .map((dir) => ({ dir, manifest: readJson<PackageJson>(root, `${dir}/package.json`) }));
}

/**
 * Parses KEY=value lines of a dotenv file. Blank lines and lines starting with "#" are ignored; a value wrapped in
 * matching single or double quotes is unwrapped; an empty value stays "" (the file's convention for "not set").
 */
export function parseEnvFile(text: string): Map<string, string> {
  const entries = new Map<string, string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line);
    if (!match) throw new Error(`not a KEY=value line: "${line}"`);
    const key = match[1] as string;
    let value = (match[2] as string).trim();
    const first = value[0];
    if (value.length >= 2 && (first === '"' || first === "'") && value.endsWith(first)) value = value.slice(1, -1);
    entries.set(key, value);
  }
  return entries;
}

/**
 * The `pnpm --filter <package> <script>` delegations of a script command, e.g. the root `db:seed` that runs the api's
 * `db:seed`.
 */
export function filterDelegations(command: string): { pkg: string; script: string }[] {
  const found: { pkg: string; script: string }[] = [];
  const re = /pnpm\s+--filter\s+(\S+)\s+(?:run\s+)?([\w:.-]+)/g;
  for (let m = re.exec(command); m; m = re.exec(command)) found.push({ pkg: m[1] as string, script: m[2] as string });
  return found;
}
