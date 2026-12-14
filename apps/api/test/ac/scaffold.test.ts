// Wave 0 acceptance tests of the API scaffold that need no database: health when the database is down, the error
// model (404, validation, internal errors). The app is built with the test helpers and receives requests through
// inject(); a "public test route" is registered with defineRoute on the app before it is ready.
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { defineRoute } from "../../src/lib/route.js";
import { createTestApp, type TestApp } from "../helpers/index.js";

const apps: TestApp[] = [];
async function newApp(...args: Parameters<typeof createTestApp>): Promise<TestApp> {
  const app = await createTestApp(...args);
  apps.push(app);
  return app;
}
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

function mediaType(header: unknown): string {
  return String(header ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
}

describe("AC-SCAF-2: health when the database connection fails", () => {
  it("AC-SCAF-2: answers 503 with status degraded and a db value other than ok", async () => {
    const app = await newApp({ config: { DATABASE_URL: "postgres://app:app@127.0.0.1:1/unreachable_test_db" } });
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(503);
    const body = res.json();
    expect(body.status).toBe("degraded");
    expect(body.db).toBeDefined();
    expect(body.db).not.toBe("ok");
  });
});

describe("AC-SCAF-3: a path that no route matches", () => {
  it("AC-SCAF-3: answers 404 problem+json with type, title, status, code and requestId and no stack", async () => {
    const app = await newApp();
    const res = await app.inject({ method: "GET", url: "/this/path/does/not/exist" });
    expect(res.statusCode).toBe(404);
    expect(mediaType(res.headers["content-type"])).toBe("application/problem+json");
    const body = res.json();
    expect(typeof body.type).toBe("string");
    expect(typeof body.title).toBe("string");
    expect(body.status).toBe(404);
    expect(typeof body.code).toBe("string");
    expect(body.code).not.toBe("");
    expect(typeof body.requestId).toBe("string");
    expect(body.requestId).not.toBe("");
    expect(Object.keys(body)).not.toContain("stack");
  });
});

describe("AC-SCAF-4: validation errors", () => {
  it("AC-SCAF-4: a name of 6 characters on a route that allows 5 answers 400 problem+json listing the field", async () => {
    const app = await newApp();
    defineRoute(
      app,
      {
        method: "POST",
        path: "/__ac/validated",
        auth: "public",
        body: z.strictObject({ name: z.string().max(5) }),
        response: z.object({ ok: z.boolean() }),
        status: 200,
        responseKind: "json",
      },
      async () => ({ ok: true }),
    );

    const rejected = await app.inject({ method: "POST", url: "/__ac/validated", payload: { name: "abcdef" } });
    expect(rejected.statusCode).toBe(400);
    expect(mediaType(rejected.headers["content-type"])).toBe("application/problem+json");
    const body = rejected.json();
    expect(Array.isArray(body.errors)).toBe(true);
    expect(body.errors.map((e: { path: string }) => e.path)).toContain("name");

    // The same route accepts a name of exactly 5 characters, so the 400 above is about the length.
    const accepted = await app.inject({ method: "POST", url: "/__ac/validated", payload: { name: "abcde" } });
    expect(accepted.statusCode).toBe(200);
  });
});

describe("AC-SCAF-6: internal errors", () => {
  it("AC-SCAF-6: a thrown error with SQL text answers 500 problem+json without the text or a stack trace", async () => {
    const app = await newApp();
    defineRoute(
      app,
      {
        method: "GET",
        path: "/__ac/explode",
        auth: "public",
        response: z.object({}),
        status: 200,
        responseKind: "json",
      },
      async () => {
        throw new Error("select * from secret_table");
      },
    );

    const res = await app.inject({ method: "GET", url: "/__ac/explode" });
    expect(res.statusCode).toBe(500);
    expect(mediaType(res.headers["content-type"])).toBe("application/problem+json");
    const body = res.json();
    expect(typeof body.requestId).toBe("string");
    expect(body.requestId).not.toBe("");
    expect(res.body).not.toContain("select * from secret_table");
    expect(res.body).not.toContain("secret_table");
    expect(Object.keys(body)).not.toContain("stack");
    expect(res.body).not.toMatch(/\n\s+at\s/);
    expect(res.body).not.toMatch(/\.(ts|js):\d+/);
  });
});
