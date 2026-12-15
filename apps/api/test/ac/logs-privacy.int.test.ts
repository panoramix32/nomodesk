// Wave 2 acceptance test of log privacy (SPEC §7, §9): at level debug, writing a client, writing an entry and searching
// leave no client name, note text, search term or e-mail address in the log output.
import { afterEach, describe, expect, it } from "vitest";
import type { Client } from "@nomodesk/shared";
import type { TestApp } from "../helpers/index.js";
import { captureLogs } from "../helpers/index.js";
import { matterByCode } from "../helpers/ac/office.js";
import { body, call, seededWorld } from "../helpers/ac/wave2.js";

let app: TestApp | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

const CLIENT_EMAIL = "omega.pelatis@example.test";

describe("AC-SEC-7: logs carry no personal text", () => {
  it("AC-SEC-7: creating a client, posting an entry and searching for ωμέγα at level debug leave no name, note, term or e-mail in the logs", async () => {
    const logs = captureLogs();
    const world = await seededWorld({ logStream: logs.stream, config: { LOG_LEVEL: "debug" } });
    app = world.app;
    const matter = await matterByCode("Φ-2026/041");

    const created = await call(app, "mt", "POST", "/clients", { name: "Δοκιμαστικός Πελάτης Ωμέγα", type: "natural", email: CLIENT_EMAIL });
    expect(created.statusCode).toBe(201);
    expect(body<Client>(created).name).toBe("Δοκιμαστικός Πελάτης Ωμέγα");
    const posted = await call(app, "mt", "POST", `/matters/${matter.id}/events`, {
      occurredOn: "2026-12-14", kind: "note", note: "απόρρητο κείμενο ωμέγα", billable: true,
    });
    expect(posted.statusCode).toBe(201);
    const search = await call(app, "mt", "GET", `/lookup?q=${encodeURIComponent("ωμέγα")}`);
    expect(search.statusCode).toBe(200);

    const text = logs.text();
    expect(logs.lines().length, "the three requests were logged").toBeGreaterThan(0);
    const forbidden = [
      "Ωμέγα", "ωμέγα", "ΩΜΕΓΑ", "ωμεγα", "απόρρητο", CLIENT_EMAIL, "omega.pelatis",
      encodeURIComponent("ωμέγα"), encodeURIComponent("Ωμέγα"), encodeURIComponent("ωμέγα").toLowerCase(),
      JSON.stringify("ωμέγα").slice(1, -1), "Δοκιμαστικός Πελάτης",
    ];
    for (const term of forbidden) expect(text, `the logs must not contain ${JSON.stringify(term)}`).not.toContain(term);
    expect(text).not.toContain("\\u03c9");
  });
});
