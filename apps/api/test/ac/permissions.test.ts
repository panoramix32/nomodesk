// Wave 0 acceptance test of default-deny authentication.
import { afterEach, describe, expect, it } from "vitest";
import { createTestApp, type TestApp } from "../helpers/index.js";

let app: TestApp | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

describe("AC-PERM-1: default deny", () => {
  it("AC-PERM-1: a route registered without a public marking answers 401 without a session and never runs", async () => {
    app = await createTestApp();
    let handlerRuns = 0;
    const handler = async () => {
      handlerRuns += 1;
      return { secret: "reached" };
    };
    app.route({ method: "GET", url: "/__ac/unmarked", handler });
    app.route({ method: "POST", url: "/__ac/unmarked-with-empty-config", config: {}, handler });

    const get = await app.inject({ method: "GET", url: "/__ac/unmarked" });
    expect(get.statusCode).toBe(401);
    expect(get.body).not.toContain("reached");

    const post = await app.inject({ method: "POST", url: "/__ac/unmarked-with-empty-config", payload: {} });
    expect(post.statusCode).toBe(401);

    expect(handlerRuns).toBe(0);
  });
});
