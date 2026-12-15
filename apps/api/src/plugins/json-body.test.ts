// The app-wide JSON body parser through buildApp and inject(): an empty JSON body is no body on every route of every
// encapsulated context, a route that requires a body still answers 400 validation, and broken, poisoned or oversized
// JSON keeps the house answers. No database: the unit config points DATABASE_URL at an unroutable port.
import { EmptyResponse, type RouteDef } from "@nomodesk/shared";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { buildApp } from "../app.js";
import type { AuditEntry, AuditRecorder } from "../lib/audit.js";
import { defineRoute } from "../lib/route.js";
import jsonBodyPlugin, { isEmptyBody } from "./json-body.js";

class SilentAudit implements AuditRecorder {
  readonly entries: AuditEntry[] = [];
  async record(_db: unknown, entry: AuditEntry) {
    this.entries.push(entry);
  }
}

const bodyless = {
  method: "DELETE",
  path: "/__t/things/:id",
  auth: "public",
  params: z.object({ id: z.string() }),
  status: 204,
  responseKind: "empty",
  response: EmptyResponse,
} as const satisfies RouteDef;

const withBody = {
  method: "POST",
  path: "/__t/things",
  auth: "public",
  body: z.object({ name: z.string().min(1) }),
  status: 201,
  responseKind: "json",
  response: z.object({ name: z.string() }),
} as const satisfies RouteDef;

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

/** The real app without modules, plus one encapsulated child holding the two routes (as a module would). */
async function appWithModuleRoutes(): Promise<{ app: FastifyInstance; deleted: string[] }> {
  const deleted: string[] = [];
  const instance = await buildApp({ modulesDir: false, audit: new SilentAudit(), config: { LOG_LEVEL: "silent" } });
  await instance.register(async (child) => {
    defineRoute(child, bodyless, async (request) => {
      deleted.push(request.params.id);
    });
    defineRoute(child, withBody, async (request) => ({ name: request.body.name }));
  });
  return { app: instance, deleted };
}

const json = (instance: FastifyInstance, method: "POST" | "DELETE", url: string, payload: string) =>
  instance.inject({ method, url, headers: { "content-type": "application/json" }, payload });

describe("empty JSON bodies across the app", () => {
  it("reads only an empty or blank body as none", () => {
    expect(isEmptyBody("")).toBe(true);
    expect(isEmptyBody("  \n\t")).toBe(true);
    expect(isEmptyBody("{}")).toBe(false);
    expect(isEmptyBody("null")).toBe(false);
  });

  it("lets a bodyless DELETE of a module context through with an empty or blank JSON body", async () => {
    const built = await appWithModuleRoutes();
    app = built.app;
    expect((await json(app, "DELETE", "/__t/things/a", "")).statusCode).toBe(204);
    expect((await json(app, "DELETE", "/__t/things/b", "   ")).statusCode).toBe(204);
    expect(built.deleted).toEqual(["a", "b"]);
  });

  it("still answers 400 validation.failed when a route that needs a body gets an empty one", async () => {
    ({ app } = await appWithModuleRoutes());
    const res = await json(app, "POST", "/__t/things", "");
    expect(res.statusCode).toBe(400);
    expect(res.headers["content-type"]).toMatch(/^application\/problem\+json/);
    expect(res.json().code).toBe("validation.failed");
  });

  it("parses a JSON body as before", async () => {
    ({ app } = await appWithModuleRoutes());
    const res = await json(app, "POST", "/__t/things", '{"name":"Ana"}');
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({ name: "Ana" });
  });

  it("answers broken, prototype-poisoned and constructor-poisoned JSON with the house 400", async () => {
    ({ app } = await appWithModuleRoutes());
    for (const payload of ["{broken", '{"__proto__":{"x":1}}', '{"constructor":{"prototype":{"x":1}}}']) {
      const res = await json(app, "POST", "/__t/things", payload);
      expect(res.statusCode, payload).toBe(400);
      expect(res.headers["content-type"], payload).toMatch(/^application\/problem\+json/);
      expect(res.json().code, payload).toBe("request.invalid");
    }
  });

  it("keeps the 1 MB body limit (413) on module routes", async () => {
    ({ app } = await appWithModuleRoutes());
    const res = await json(app, "POST", "/__t/things", JSON.stringify({ name: "x".repeat(1024 * 1024) }));
    expect(res.statusCode).toBe(413);
    expect(res.json().code).toBe("request.too-large");
  });

  it("applies to every context once registered on the root through fastify-plugin", async () => {
    const bare = Fastify();
    app = bare;
    await bare.register(jsonBodyPlugin);
    await bare.register(async (child) => {
      await child.register(async (grandchild) => {
        grandchild.post("/echo", async (req) => ({ body: req.body ?? "none" }));
      });
    });
    const send = (payload: string) => json(bare, "POST", "/echo", payload);
    expect((await send("")).json()).toEqual({ body: "none" });
    expect((await send('{"a":1}')).json()).toEqual({ body: { a: 1 } });
    expect((await send("{broken")).statusCode).toBe(400);
  });
});
