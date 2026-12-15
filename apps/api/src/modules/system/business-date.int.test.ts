// Integration tests of GET /business-date: the Athens date of the business clock just before and just after midnight
// in Athens, never cached, no database statement and no audit row, 401 without a session. Self-contained (src/ cannot
// import test/): fake sessions chosen by header and an audit recorder that keeps the rows in memory.
import type { FastifyInstance, FastifyRequest } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AuditEntry, AuditRecorder } from "../../lib/audit.js";

class Recorder implements AuditRecorder {
  entries: AuditEntry[] = [];
  async record(_db: unknown, entry: AuditEntry): Promise<void> {
    this.entries.push(structuredClone(entry));
  }
}

const HEADER = "x-test-person";
let app: FastifyInstance | null = null;
let audit: Recorder;

async function start(fixedNow: string): Promise<FastifyInstance> {
  audit = new Recorder();
  app = await buildApp({
    audit,
    config: { LOG_LEVEL: "silent", FIXED_NOW: fixedNow } as never,
    sessionResolver: async (request: FastifyRequest) =>
      request.headers[HEADER] === "np"
        ? { personId: "00000000-0000-4000-8000-000000000001", practiceId: "00000000-0000-4000-8000-000000000002", isAdmin: false, authUserId: "auth-np" }
        : null,
  });
  await app.ready();
  return app;
}

afterEach(async () => {
  await app?.close();
  app = null;
});

const ask = (a: FastifyInstance, signedIn = true) =>
  a.inject({ method: "GET", url: "/business-date", headers: signedIn ? { [HEADER]: "np" } : {} });

describe("GET /business-date", () => {
  it("answers the Athens date one second before midnight in Athens", async () => {
    const res = await ask(await start("2026-12-14T23:59:59+02:00"));
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ businessDate: "2026-12-14" });
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  it("answers the next day one second after midnight in Athens, while it is still the day before in UTC", async () => {
    const res = await ask(await start("2026-12-14T22:00:01Z"));
    expect(res.json()).toEqual({ businessDate: "2026-12-15" });
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  it("sends no database statement and records no audit row", async () => {
    const a = await start("2026-12-14T09:00:00+02:00");
    const client = a.db.$client;
    const original = client.query.bind(client);
    let statements = 0;
    (client as unknown as { query: unknown }).query = (...args: unknown[]) => {
      statements += 1;
      return (original as (...rest: unknown[]) => unknown)(...args);
    };
    try {
      expect((await ask(a)).statusCode).toBe(200);
    } finally {
      (client as unknown as { query: unknown }).query = original;
    }
    expect(statements).toBe(0);
    expect(audit.entries).toHaveLength(0);
  });

  it("answers 401 without a session and with no date", async () => {
    const res = await ask(await start("2026-12-14T09:00:00+02:00"), false);
    expect(res.statusCode).toBe(401);
    expect(res.body).not.toContain("2026-12-14");
    expect(audit.entries).toHaveLength(0);
  });
});
