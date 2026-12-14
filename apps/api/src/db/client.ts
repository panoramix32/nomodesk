// The database client: one node-postgres pool per app, wrapped by Drizzle with the v1 schema. DATABASE_URL in
// development and tests; otherwise the PGHOST/PGPORT/PGUSER/PGPASSWORD/PGDATABASE parts (production compose), so a
// URL is never built from the password. The pool connects lazily: the API boots with the database down and /health
// reports it.
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import type { Env } from "../config/env.js";
import * as schema from "./schema/index.js";

export { schema };
export type Schema = typeof schema;
export type Db = NodePgDatabase<Schema> & { $client: pg.Pool };
/** The transaction handle Drizzle passes to `db.transaction(fn)`. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

type DbEnv = Pick<Env, "DATABASE_URL" | "PGHOST" | "PGPORT" | "PGUSER" | "PGPASSWORD" | "PGDATABASE">;

/** Pool options from the configuration; connection waits are bounded so a dead database fails fast. */
export function poolConfig(env: DbEnv): pg.PoolConfig {
  const base: pg.PoolConfig = {
    max: 10,
    connectionTimeoutMillis: 3_000,
    idleTimeoutMillis: 30_000,
    application_name: "nomodesk-api",
  };
  if (env.DATABASE_URL) return { ...base, connectionString: env.DATABASE_URL };
  return {
    ...base,
    ...(env.PGHOST ? { host: env.PGHOST } : {}),
    ...(env.PGPORT ? { port: env.PGPORT } : {}),
    ...(env.PGUSER ? { user: env.PGUSER } : {}),
    ...(env.PGPASSWORD ? { password: env.PGPASSWORD } : {}),
    ...(env.PGDATABASE ? { database: env.PGDATABASE } : {}),
  };
}

export interface DbHandle {
  db: Db;
  pool: pg.Pool;
}

/** A pool and its Drizzle wrapper. An idle client's error is handed to `onError` instead of crashing the process. */
export function createDb(env: DbEnv, onError: (err: Error) => void = () => {}): DbHandle {
  const pool = new pg.Pool(poolConfig(env));
  pool.on("error", onError);
  const db = drizzle(pool, { schema }) as Db;
  return { db, pool };
}

/** Runs `fn` in one transaction (a savepoint when `db` is already a transaction); rolls back when `fn` throws. */
export function withTransaction<T>(db: Db | Tx, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(fn);
}

/** `select 1` with a deadline: "ok" or "error" for the health registry. */
export async function pingDb(pool: pg.Pool, timeoutMs = 3_000): Promise<"ok" | "error"> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const query = pool.query("select 1").then(() => "ok" as const);
    const deadline = new Promise<"error">((resolve) => {
      timer = setTimeout(() => resolve("error"), timeoutMs);
    });
    return await Promise.race([query, deadline]);
  } catch {
    return "error";
  } finally {
    if (timer) clearTimeout(timer);
  }
}
