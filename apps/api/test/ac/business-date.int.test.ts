// Wave 3 acceptance test of the business-date route (SPEC §4.7, §5, §7, ADR-27): the Athens date of the business clock,
// never cached, never recorded. Seeded data on the reference day; the recorder of the test app keeps the rows in memory.
import { afterEach, describe, expect, it } from "vitest";
import type { TestApp } from "../helpers/index.js";
import { call, seededWorld } from "../helpers/ac/wave2.js";

let app: TestApp | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

describe("AC-DATE-1: GET /business-date", () => {
  it("AC-DATE-1: NP's three requests each answer 200 with exactly the business date and Cache-Control no-store and add no audit row, and a request without a session answers 401", async () => {
    const world = await seededWorld();
    app = world.app;
    world.app.recordedAudit!.clear();

    for (let n = 1; n <= 3; n += 1) {
      const res = await call(app, "np", "GET", "/business-date");
      expect(res.statusCode, `request ${n}`).toBe(200);
      expect(JSON.parse(res.body), `request ${n}`).toEqual({ businessDate: "2026-12-14" });
      expect(res.headers["cache-control"], `request ${n}`).toBe("no-store");
    }
    expect(world.app.recordedAudit!.entries, "no audit row").toHaveLength(0);

    const anonymous = await call(app, null, "GET", "/business-date");
    expect(anonymous.statusCode).toBe(401);
  });
});
