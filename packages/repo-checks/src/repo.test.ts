import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  filterDelegations,
  findRepoRoot,
  parseEnvFile,
  readJson,
  readText,
  rootScripts,
  workspacePackages,
} from "./repo.js";

const tmp = mkdtempSync(path.join(os.tmpdir(), "repo-checks-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe("repo helpers", () => {
  it("parses KEY=value lines, skipping comments and unwrapping quotes", () => {
    const text = ["# comment", "", "A=1", 'B="Two words <x@y>"', "C='single'", "EMPTY=", "  D=indented"].join("\r\n");
    expect(Object.fromEntries(parseEnvFile(text))).toEqual({
      A: "1",
      B: "Two words <x@y>",
      C: "single",
      EMPTY: "",
      D: "indented",
    });
  });

  it("rejects a line that is not KEY=value", () => {
    expect(() => parseEnvFile("export A=1")).toThrow(/not a KEY=value line/);
  });

  it("finds the pnpm --filter delegations of a script command", () => {
    expect(filterDelegations("pnpm --filter @nomodesk/api db:seed")).toEqual([
      { pkg: "@nomodesk/api", script: "db:seed" },
    ]);
    expect(filterDelegations("pnpm --filter ./e2e run test:e2e && pnpm --filter x y")).toEqual([
      { pkg: "./e2e", script: "test:e2e" },
      { pkg: "x", script: "y" },
    ]);
    expect(filterDelegations("turbo run dev")).toEqual([]);
  });

  it("walks up to the directory holding pnpm-workspace.yaml", () => {
    const root = path.join(tmp, "ws");
    mkdirSync(path.join(root, "apps", "one", "src"), { recursive: true });
    mkdirSync(path.join(root, "apps", "not-a-package"), { recursive: true });
    mkdirSync(path.join(root, "tools"), { recursive: true });
    writeFileSync(path.join(root, "pnpm-workspace.yaml"), "packages:\n  - apps/*\n  - tools\n");
    writeFileSync(path.join(root, "apps", "one", "package.json"), JSON.stringify({ name: "one" }));
    writeFileSync(path.join(root, "tools", "package.json"), JSON.stringify({ name: "tools", scripts: { a: "b" } }));
    expect(findRepoRoot(path.join(root, "apps", "one", "src"))).toBe(root);
    expect(workspacePackages(root).map((p) => [p.dir, p.manifest.name])).toEqual([
      ["apps/one", "one"],
      ["tools", "tools"],
    ]);
  });

  it("throws when no pnpm-workspace.yaml exists above the start directory", () => {
    const lonely = mkdtempSync(path.join(tmp, "lonely-"));
    expect(() => findRepoRoot(lonely)).toThrow(/no pnpm-workspace.yaml/);
  });
});

describe("workspace scaffold", () => {
  const root = findRepoRoot();
  const packages = workspacePackages(root);

  it("holds the seven workspace packages", () => {
    expect(packages.map((p) => p.manifest.name).sort()).toEqual([
      "@nomodesk/api",
      "@nomodesk/api-client",
      "@nomodesk/e2e",
      "@nomodesk/repo-checks",
      "@nomodesk/shared",
      "@nomodesk/ui-tokens",
      "@nomodesk/web",
    ]);
  });

  it("defines the root scripts, and every delegated script exists in its package", () => {
    const scripts = rootScripts(root);
    for (const name of [
      "dev",
      "build",
      "lint",
      "typecheck",
      "test:unit",
      "test:integration",
      "db:migrate",
      "db:seed",
    ]) {
      expect(scripts[name], name).toBeTypeOf("string");
    }
    for (const command of Object.values(scripts)) {
      for (const { pkg, script } of filterDelegations(command)) {
        const target = packages.find((p) => p.manifest.name === pkg || `./${p.dir}` === pkg);
        expect(target, `${command}: package ${pkg}`).toBeDefined();
        expect(target?.manifest.scripts?.[script], `${command}: script ${script}`).toBeTypeOf("string");
      }
    }
  });

  it("never lets a test script pass without tests", () => {
    const all = [
      { dir: ".", manifest: readJson<{ scripts?: Record<string, string> }>(root, "package.json") },
      ...packages,
    ];
    for (const { dir, manifest } of all) {
      for (const [name, command] of Object.entries(manifest.scripts ?? {})) {
        expect(command, `${dir} ${name}`).not.toMatch(/passWithNoTests/);
      }
    }
  });

  it("declares the test environment of the test tasks so turbo passes it through", () => {
    const turbo = readJson<{ tasks: Record<string, { env?: string[]; passThroughEnv?: string[] }> }>(
      root,
      "turbo.json",
    );
    const vars = ["TEST_DATABASE_URL", "FORGE_TEST_WORKERS", "FORGE_TEST_SCHEMA_PREFIX", "FIXED_NOW"];
    for (const task of ["test:unit", "test:integration"]) {
      const declared = [...(turbo.tasks[task]?.env ?? []), ...(turbo.tasks[task]?.passThroughEnv ?? [])];
      expect(declared, task).toEqual(expect.arrayContaining(vars));
    }
    expect(turbo.tasks["test:integration"]?.env).toEqual(expect.arrayContaining(vars));
  });

  it("documents every environment variable in .env.example with a placeholder signing secret", () => {
    const env = parseEnvFile(readText(root, ".env.example"));
    const expected = [
      "NODE_ENV",
      "HOST",
      "PORT",
      "APP_VERSION",
      "LOG_LEVEL",
      "DATABASE_URL",
      "PGHOST",
      "PGPORT",
      "PGUSER",
      "PGPASSWORD",
      "PGDATABASE",
      "AUTH_SECRET",
      "PUBLIC_WEB_URL",
      "PUBLIC_API_URL",
      "CORS_ORIGINS",
      "TRUST_PROXY",
      "SMTP_URL",
      "MAIL_FROM",
      "STORAGE_DRIVER",
      "STORAGE_FS_DIR",
      "STORAGE_QUOTA_BYTES",
      "UPLOAD_MAX_BYTES",
      "S3_ENDPOINT",
      "S3_REGION",
      "S3_BUCKET",
      "S3_ACCESS_KEY_ID",
      "S3_SECRET_ACCESS_KEY",
      "S3_FORCE_PATH_STYLE",
      "AUDIT_RETENTION_MONTHS",
      "DEMO_MODE",
      "SEED_USER_PASSWORD",
      "FIXED_NOW",
      "NEXT_PUBLIC_API_URL",
      "API_INTERNAL_URL",
      "WEB_PORT",
    ];
    expect([...env.keys()].sort()).toEqual([...expected].sort());
    expect(env.get("AUTH_SECRET")).toMatch(/change-me/);
    expect(env.get("AUTH_SECRET")?.length).toBeGreaterThanOrEqual(32);
    expect(env.get("SEED_USER_PASSWORD")).toBe("");
    expect(env.get("FIXED_NOW")).toBe("");
    expect(env.get("PORT")).toBe("8080");
    expect(env.get("WEB_PORT")).toBe("3000");
  });
});
