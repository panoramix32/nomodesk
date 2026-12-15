import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { fieldConflict, fieldError, isUniqueViolation, requireAdmin } from "./guard.js";
import { acceptEmptyJsonBody, isEmptyBody } from "./json-body.js";

const request = (auth: unknown) => ({ auth, method: "POST", routeOptions: { url: "/x" } }) as never;
const ids = { personId: "p", practiceId: "o", authUserId: "a" };

describe("admin check", () => {
  it("returns the caller for an admin and answers 403 auth.forbidden for anyone else", () => {
    expect(requireAdmin(request({ ...ids, isAdmin: true }))).toMatchObject({ personId: "p" });
    expect(() => requireAdmin(request({ ...ids, isAdmin: false }))).toThrow(
      expect.objectContaining({ status: 403, code: "auth.forbidden" }),
    );
  });

  it("treats a handler reached without a session as a wiring fault, never as an admin", () => {
    expect(() => requireAdmin(request(null))).toThrow(/without a session/);
  });
});

describe("field problems", () => {
  it("names the field under validation.failed with 400 or 409", () => {
    expect(fieldError("name", "x.y")).toMatchObject({
      status: 400,
      code: "validation.failed",
      extra: { errors: [{ path: "name", code: "x.y" }] },
    });
    expect(fieldConflict("email", "x.y")).toMatchObject({ status: 409, code: "validation.failed" });
  });
});

describe("unique violations", () => {
  it("recognises 23505 on the error or on its cause, optionally on named constraints", () => {
    const pg = { code: "23505", constraint: "categories_practice_name_key" };
    expect(isUniqueViolation(pg)).toBe(true);
    expect(isUniqueViolation({ message: "wrapped", cause: pg }, ["categories_practice_name_key"])).toBe(true);
    expect(isUniqueViolation(pg, ["templates_practice_category_name_key"])).toBe(false);
    expect(isUniqueViolation({ code: "23503" })).toBe(false);
    expect(isUniqueViolation(new Error("plain"))).toBe(false);
    expect(isUniqueViolation(null)).toBe(false);
  });
});

describe("empty JSON bodies", () => {
  it("reads an empty JSON body as none and still refuses broken or poisoned JSON", async () => {
    expect(isEmptyBody("  \n")).toBe(true);
    expect(isEmptyBody("{}")).toBe(false);
    const app = Fastify();
    await app.register(async (child) => {
      acceptEmptyJsonBody(child);
      child.post("/echo", async (req) => ({ body: req.body ?? "none" }));
    });
    const send = (payload: string) =>
      app.inject({ method: "POST", url: "/echo", headers: { "content-type": "application/json" }, payload });
    expect((await send("")).json()).toEqual({ body: "none" });
    expect((await send('{"a":1}')).json()).toEqual({ body: { a: 1 } });
    expect((await send("{broken")).statusCode).toBe(400);
    expect((await send('{"__proto__":{"x":1}}')).statusCode).toBe(400);
    await app.close();
  });
});
