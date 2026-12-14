// Wave 0 acceptance test of /health against a reachable PostgreSQL (the worker schema of test/setup/db.ts).
import { afterEach, describe, expect, it } from "vitest";
import { createTestApp, type TestApp } from "../helpers/index.js";

let app: TestApp | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

describe("AC-SCAF-1: health with a reachable database", () => {
  it("AC-SCAF-1: answers 200 with status ok, db ok and the configured APP_VERSION", async () => {
    app = await createTestApp({ config: { APP_VERSION: "7.8.9-test" } });
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe("ok");
    expect(body.db).toBe("ok");
    expect(body.version).toBe("7.8.9-test");
  });
});
