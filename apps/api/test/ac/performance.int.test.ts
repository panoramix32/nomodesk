// Wave 1 acceptance test of the read-path latency (SPEC §12.3): the demo data, one app instance built once (with the
// real audit recorder, as in production), 10 discarded warm-up requests per route, then 50 timed calls through
// `app.inject`.
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../../src/app.js";
import { asPerson, truncateAll } from "../helpers/index.js";
import { matterByCode, NAMES, personByName, seedDemo, vortypClient } from "../helpers/ac/office.js";

let app: FastifyInstance | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

describe("AC-NFR-1: read latency", () => {
  it("AC-NFR-1: the 95th percentile of 50 sequential calls is at most 300 ms for Σήμερα, Φάκελοι, a client card and a matter page", async () => {
    await truncateAll();
    await seedDemo();
    const maria = await personByName(NAMES.mt);
    const client = await vortypClient();
    const matter = await matterByCode("Φ-2026/041");
    app = await buildApp({ sessionResolver: asPerson(maria), config: { LOG_LEVEL: "silent" } });
    const api = app;

    const targets = [
      { route: "GET /today", url: "/today" },
      { route: "GET /register", url: "/register" },
      { route: "GET /clients/:id", url: `/clients/${client.id}` },
      { route: "GET /matters/:id", url: `/matters/${matter.id}` },
    ];
    const p95: Record<string, number> = {};
    const statuses: Record<string, number[]> = {};
    for (const target of targets) {
      const seen: number[] = [];
      for (let i = 0; i < 10; i += 1) seen.push((await api.inject({ method: "GET", url: target.url })).statusCode);
      const timings: number[] = [];
      for (let i = 0; i < 50; i += 1) {
        const started = performance.now();
        const res = await api.inject({ method: "GET", url: target.url });
        timings.push(performance.now() - started);
        seen.push(res.statusCode);
      }
      timings.sort((a, b) => a - b);
      p95[target.route] = timings[Math.ceil(0.95 * timings.length) - 1] as number;
      statuses[target.route] = [...new Set(seen)];
    }
    expect(statuses).toEqual({
      "GET /today": [200],
      "GET /register": [200],
      "GET /clients/:id": [200],
      "GET /matters/:id": [200],
    });
    for (const [route, value] of Object.entries(p95)) expect(value, `p95 of ${route}`).toBeLessThanOrEqual(300);
  });
});
