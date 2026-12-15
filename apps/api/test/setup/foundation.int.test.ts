// The foundation against the worker's Postgres schema (test/setup/db.ts): /health with a reachable database, the
// transaction helper, and the truncate helper that keeps drizzle's journal.
import { sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/app.js";
import { withTransaction } from "../../src/db/client.js";
import { practices } from "../../src/db/schema/index.js";
import { dataTables, testSchema, truncateAll } from "./pg.js";

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildApp({ config: { LOG_LEVEL: "silent", APP_VERSION: "9.9.9" } });
  await app.ready();
});

afterAll(async () => {
  await app?.close();
});

describe("GET /health with a reachable database", () => {
  it("answers 200 with status ok, db ok and the version", async () => {
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok", db: "ok", storage: "off", version: "9.9.9" });
  });
});

describe("database client", () => {
  it("queries the worker schema through search_path", async () => {
    const { rows } = await app.db.execute<{ schema: string }>(sql`select current_schema() as schema`);
    expect(rows[0]?.schema).toBe(testSchema());
  });

  it("commits a transaction and rolls one back when the callback throws", async () => {
    await withTransaction(app.db, (tx) => tx.insert(practices).values({ name: "Kept" }));
    await expect(
      withTransaction(app.db, async (tx) => {
        await tx.insert(practices).values({ name: "Rolled back" });
        throw new Error("abort (test)");
      }),
    ).rejects.toThrow("abort (test)");
    const names = (await app.db.select({ name: practices.name }).from(practices)).map((r) => r.name);
    expect(names).toContain("Kept");
    expect(names).not.toContain("Rolled back");
  });
});

describe("truncate helper", () => {
  it("empties the data tables and keeps the migration journal", async () => {
    await app.db.insert(practices).values({ name: "To be truncated" });
    await truncateAll();
    expect(await app.db.select().from(practices)).toEqual([]);
    expect(await dataTables(testSchema())).not.toContain("__drizzle_migrations");
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    try {
      const { rows } = await client.query<{ n: string }>("select count(*)::text as n from __drizzle_migrations");
      expect(Number(rows[0]?.n)).toBeGreaterThan(0);
    } finally {
      await client.end();
    }
  });
});
