// The test helpers behave as later cards rely on: pinned clock, recording audit wins, fake sessions, log capture.
import { describe, expect, it } from "vitest";
import { defineRoute } from "../../src/lib/route.js";
import { routes } from "@nomodesk/shared";
import { z } from "zod";
import { testSchema, workerDatabaseUrl } from "../setup/pg.js";
import { asPeople, asPerson, captureLogs, createTestApp, RecordingAudit } from "./index.js";

const practiceId = "00000000-0000-4000-8000-000000000001";
const person = { id: "00000000-0000-4000-8000-0000000000b1", practiceId };

describe("createTestApp", () => {
  it("pins the business clock and installs a RecordingAudit", async () => {
    const app = await createTestApp({ modulesDir: false });
    expect(app.clock.today()).toBe("2026-12-14");
    expect(app.recordedAudit).toBeInstanceOf(RecordingAudit);
    expect(app.audit).toBe(app.recordedAudit);
    await app.close();
  });

  it("serves the system routes", async () => {
    const app = await createTestApp({ config: { DEMO_MODE: true } });
    const res = await app.inject({ method: "GET", url: routes.config.path });
    expect(res.json().demoMode).toBe(true);
    await app.close();
  });
});

describe("RecordingAudit", () => {
  it("records copies and fails on demand", async () => {
    const audit = new RecordingAudit();
    const entry = { practiceId, actorPersonId: null, action: "view", entityType: "today" } as const;
    await audit.record({} as never, entry);
    expect(audit.byAction("view")).toHaveLength(1);
    audit.fail();
    await expect(audit.record({} as never, entry)).rejects.toThrow();
    audit.succeed().clear();
    expect(audit.entries).toEqual([]);
  });
});

describe("fake sessions", () => {
  it("asPerson signs every request in; asPeople picks by header", async () => {
    const fake = { headers: {} } as never;
    expect(await asPerson(person)(fake)).toMatchObject({ personId: person.id, practiceId, isAdmin: false });
    const resolver = asPeople({ ana: person });
    expect(await resolver({ headers: { "x-test-person": "ana" } } as never)).toMatchObject({ personId: person.id });
    expect(await resolver(fake)).toBeNull();
  });
});

describe("captureLogs", () => {
  it("collects the JSON lines of a request", async () => {
    const logs = captureLogs();
    const app = await createTestApp({ modulesDir: false, logStream: logs.stream, sessionResolver: asPerson(person) });
    defineRoute(
      app,
      { method: "GET", path: "/__h/x", auth: "user", response: z.object({}), status: 200, responseKind: "json" },
      async () => ({}),
    );
    await app.inject({ method: "GET", url: "/__h/x" });
    const line = logs.records().find((r) => r.msg === "request completed");
    expect(line).toMatchObject({ route: "/__h/x", status: 200, personId: person.id });
    await app.close();
  });
});

describe("worker schema", () => {
  it("derives the schema from the prefix and pool id and puts it on the search_path", () => {
    expect(testSchema({ FORGE_TEST_SCHEMA_PREFIX: "forge_w", VITEST_POOL_ID: "3" })).toBe("forge_w3");
    expect(() => testSchema({ FORGE_TEST_SCHEMA_PREFIX: "bad-name", VITEST_POOL_ID: "1" })).toThrow();
    const url = new URL(workerDatabaseUrl("forge_w2", "postgres://app:app@127.0.0.1:55432/app_test"));
    expect(url.searchParams.get("options")).toBe("-c search_path=forge_w2,public");
  });
});
