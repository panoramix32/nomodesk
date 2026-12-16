// The security plugin's default Cache-Control: every answer is no-store unless its route set a policy itself.
// No database: the unit config points DATABASE_URL at an unroutable port.
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import type { AuditEntry, AuditRecorder } from "../lib/audit.js";
import { problem } from "../lib/problem.js";

class NoAudit implements AuditRecorder {
  readonly entries: AuditEntry[] = [];
  async record(_db: unknown, entry: AuditEntry) {
    this.entries.push(entry);
  }
}

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function appWithRoutes(): Promise<FastifyInstance> {
  const instance = await buildApp({ modulesDir: false, audit: new NoAudit(), config: { LOG_LEVEL: "silent" } });
  instance.get("/__t/json", { config: { auth: "public" } }, async () => ({ client: "Παπαδόπουλος" }));
  instance.get("/__t/feed", { config: { auth: "public" } }, async (_request, reply) => {
    reply.header("cache-control", "private, max-age=300");
    return "BEGIN:VCALENDAR";
  });
  instance.get("/__t/fails", { config: { auth: "public" } }, async () => {
    throw problem(409, "conflict");
  });
  return instance;
}

describe("Cache-Control default", () => {
  it("marks a JSON answer no-store", async () => {
    app = await appWithRoutes();
    const res = await app.inject({ method: "GET", url: "/__t/json" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  it("keeps a policy the route set itself", async () => {
    app = await appWithRoutes();
    const res = await app.inject({ method: "GET", url: "/__t/feed" });
    expect(res.headers["cache-control"]).toBe("private, max-age=300");
  });

  it("marks problem answers and the not-found answer no-store", async () => {
    app = await appWithRoutes();
    const failed = await app.inject({ method: "GET", url: "/__t/fails" });
    expect(failed.statusCode).toBe(409);
    expect(failed.headers["cache-control"]).toBe("no-store");
    const missing = await app.inject({ method: "GET", url: "/nowhere" });
    expect(missing.statusCode).toBe(404);
    expect(missing.headers["cache-control"]).toBe("no-store");
  });
});
