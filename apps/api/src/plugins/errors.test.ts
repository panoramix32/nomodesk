// Field codes of a validation answer: a zod `custom` issue of the shared contract answers the allow-listed code it
// carries (the free-text rule, the invoice amount bound); every other issue keeps its zod code. Through buildApp and
// inject() on public test routes whose bodies are the shared request schemas; no database.
import { CreateClientRequest, RecordInvoiceRequest, type RouteDef } from "@nomodesk/shared";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { buildApp } from "../app.js";
import type { AuditEntry, AuditRecorder } from "../lib/audit.js";
import { defineRoute } from "../lib/route.js";
import { issueCode } from "./errors.js";

class RecordingAudit implements AuditRecorder {
  readonly entries: AuditEntry[] = [];
  async record(_db: unknown, entry: AuditEntry) {
    this.entries.push(entry);
  }
}

const testRoute = <B extends z.ZodType>(path: string, body: B) =>
  ({
    method: "POST",
    path,
    auth: "public",
    body,
    response: z.object({ ok: z.boolean() }),
    status: 201,
    responseKind: "json",
  }) as const satisfies RouteDef;

const clientRoute = testRoute("/__t/client", CreateClientRequest);
const invoiceRoute = testRoute("/__t/invoice", RecordInvoiceRequest);
const customRoute = testRoute(
  "/__t/custom",
  z.object({ name: z.string().refine((value) => value !== "x", { message: "free text a user could read" }) }),
);

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function appWithRoutes(): Promise<FastifyInstance> {
  const built = await buildApp({ audit: new RecordingAudit(), modulesDir: false, config: { LOG_LEVEL: "silent" } });
  defineRoute(built, clientRoute, async () => ({ ok: true }));
  defineRoute(built, invoiceRoute, async () => ({ ok: true }));
  defineRoute(built, customRoute, async () => ({ ok: true }));
  return built;
}

describe("validation field codes", () => {
  it("answers a control character in a client name with control-character at name, as the client routes did in wave 2", async () => {
    app = await appWithRoutes();
    const res = await app.inject({ method: "POST", url: "/__t/client", payload: { name: "private\u0000name" } });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe("validation.failed");
    expect(res.json().errors).toEqual([{ path: "name", code: "control-character" }]);
    expect(res.body).not.toContain("private");
  });

  it("answers a lone surrogate with encoding", async () => {
    app = await appWithRoutes();
    const res = await app.inject({ method: "POST", url: "/__t/client", payload: { name: "ab\ud800cd" } });
    expect(res.statusCode).toBe(400);
    expect(res.json().errors).toEqual([{ path: "name", code: "encoding" }]);
  });

  it("answers an over-large net with amount.too-large at netCents", async () => {
    app = await appWithRoutes();
    const payload = { clientId: "00000000-0000-4000-8000-000000000001", externalNumber: "Α-1", issuedOn: "2026-12-14", netCents: 1_731_841_652 };
    const res = await app.inject({ method: "POST", url: "/__t/invoice", payload });
    expect(res.statusCode).toBe(400);
    expect(res.json().errors).toEqual([{ path: "netCents", code: "amount.too-large" }]);
  });

  it("still answers custom for any other custom issue, never its message", async () => {
    app = await appWithRoutes();
    const res = await app.inject({ method: "POST", url: "/__t/custom", payload: { name: "x" } });
    expect(res.statusCode).toBe(400);
    expect(res.json().errors).toEqual([{ path: "name", code: "custom" }]);
    expect(res.body).not.toContain("free text");
  });

  it("keeps the zod code of every non-custom issue", async () => {
    app = await appWithRoutes();
    const res = await app.inject({ method: "POST", url: "/__t/client", payload: { name: "" } });
    expect(res.json().errors).toEqual([{ path: "name", code: "too_small" }]);
  });
});

describe("issueCode", () => {
  it("takes an allow-listed code from params.code, from the nested zod params or from the message of a custom issue", () => {
    expect(issueCode({ keyword: "custom", params: { code: "encoding" } })).toBe("encoding");
    expect(issueCode({ keyword: "custom", params: { params: { code: "control-character" } } })).toBe("control-character");
    expect(issueCode({ keyword: "custom", message: "amount.too-large" })).toBe("amount.too-large");
  });

  it("refuses any code outside the allow-list, wherever it is carried", () => {
    expect(issueCode({ keyword: "custom", params: { code: "<script>" } })).toBe("custom");
    expect(issueCode({ keyword: "custom", params: { params: { code: 42 } } })).toBe("custom");
    expect(issueCode({ keyword: "custom", message: "time.end-required" })).toBe("custom");
    expect(issueCode({ keyword: "too_big", message: "control-character" })).toBe("too_big");
    expect(issueCode({})).toBe("invalid");
  });
});
