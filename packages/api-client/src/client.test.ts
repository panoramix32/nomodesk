import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { IDEMPOTENCY_HEADER } from "@nomodesk/shared";
import { createApiClient } from "./client.js";
import { ApiError, INVALID_RESPONSE_CODE, NETWORK_ERROR_CODE, isApiError } from "./errors.js";

const BASE = "https://api.example.test";
const MATTER = "00000000-0000-4000-8000-000000000001";

interface Call {
  url: string;
  init: RequestInit;
}

function stubFetch(answer: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetchStub = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = { url: String(input), init: init ?? {} };
    calls.push(call);
    return answer(call);
  });
  return { calls, fetch: fetchStub as unknown as typeof fetch };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

const problem = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/problem+json" } });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("requests", () => {
  it("sends a GET with credentials and returns the parsed body", async () => {
    const { calls, fetch } = stubFetch(() => json({ demoMode: true, mailEnabled: false, version: "1.0.0" }));
    const api = createApiClient({ baseUrl: `${BASE}/`, fetch });
    const config = await api.request("config");
    expect(config).toEqual({ demoMode: true, mailEnabled: false, version: "1.0.0" });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(`${BASE}/config`);
    expect(calls[0]?.init).toMatchObject({ method: "GET", credentials: "include" });
    expect(calls[0]?.init.body).toBeUndefined();
  });

  it("fills path parameters and serialises the query, skipping empty values", async () => {
    const { calls, fetch } = stubFetch(() => json({ events: [], nextCursor: null }));
    const api = createApiClient({ baseUrl: BASE, fetch });
    await api.request("timeline", { params: { matterId: MATTER }, query: { limit: 100, cursor: undefined } });
    expect(calls[0]?.url).toBe(`${BASE}/matters/${MATTER}/events?limit=100`);
    await api.request("lookup", { query: { q: "ραφαηλ & σια" } });
    expect(calls[1]?.url).toBe(`${BASE}/lookup?q=${encodeURIComponent("ραφαηλ & σια").replace(/%20/g, "+")}`);
  });

  it("sends a JSON body with its content type", async () => {
    const { calls, fetch } = stubFetch(() => json({ eventId: MATTER }));
    const api = createApiClient({ baseUrl: BASE, fetch });
    await api.request("actionQuickTime", { params: { actionId: MATTER }, body: { minutes: 15 } });
    expect(calls[0]?.init.method).toBe("POST");
    expect(calls[0]?.init.body).toBe(JSON.stringify({ minutes: 15 }));
    expect(new Headers(calls[0]?.init.headers).get("content-type")).toBe("application/json");
  });

  it("sends no body and no content type when the route has none", async () => {
    const { calls, fetch } = stubFetch(() => new Response(null, { status: 204 }));
    const api = createApiClient({ baseUrl: BASE, fetch });
    await expect(api.request("meReadySeen")).resolves.toBeNull();
    expect(calls[0]?.init.body).toBeUndefined();
    expect(new Headers(calls[0]?.init.headers).has("content-type")).toBe(false);
  });

  it("resolves 204 answers with null and file answers with a Blob", async () => {
    const { fetch } = stubFetch((call) =>
      call.url.endsWith("/export")
        ? new Response(new Uint8Array([80, 75, 3, 4]), { status: 200, headers: { "content-type": "application/zip" } })
        : new Response(null, { status: 204 }),
    );
    const api = createApiClient({ baseUrl: BASE, fetch });
    await expect(api.request("clientDelete", { params: { clientId: MATTER }, body: { confirmName: "X" } })).resolves.toBeNull();
    const zip = await api.request("clientExport", { params: { clientId: MATTER } });
    expect(zip).toBeInstanceOf(Blob);
    expect(zip.size).toBe(4);
  });

  it("uses the global fetch at call time when none is given", async () => {
    const { calls, fetch } = stubFetch(() => json({ status: "ok", db: "ok", version: "1" }));
    vi.stubGlobal("fetch", fetch);
    const api = createApiClient({ baseUrl: BASE });
    await expect(api.request("health")).resolves.toMatchObject({ status: "ok" });
    expect(calls).toHaveLength(1);
  });

  it("refuses a call with a missing path parameter before sending", async () => {
    const { calls, fetch } = stubFetch(() => json({}));
    const api = createApiClient({ baseUrl: BASE, fetch });
    await expect(api.request("matterPage", { params: { matterId: "" } })).rejects.toThrow(TypeError);
    expect(calls).toHaveLength(0);
  });
});

describe("idempotency key", () => {
  const KEY = "123e4567-e89b-42d3-a456-426614174000";

  it("sends the key of one-click time and of entry create as the Idempotency-Key header", async () => {
    const { calls, fetch } = stubFetch(() => json({ eventId: MATTER }));
    const api = createApiClient({ baseUrl: BASE, fetch });
    await api.request("actionQuickTime", { params: { actionId: MATTER }, body: { minutes: 30 }, idempotencyKey: KEY });
    await api.request("eventCreate", { params: { matterId: MATTER }, body: { occurredOn: "2026-12-16", note: "Σημείωμα" }, idempotencyKey: KEY });
    for (const call of calls) {
      expect(new Headers(call.init.headers).get(IDEMPOTENCY_HEADER)).toBe(KEY);
      expect(call.init.body).not.toContain(KEY);
    }
    expect(calls[0]?.url).toBe(`${BASE}/actions/${MATTER}/quick-time`);
  });

  it("sends no such header without a key, with an undefined key, or on a route that is not idempotent", async () => {
    const { calls, fetch } = stubFetch(() => json({ eventId: MATTER }));
    const api = createApiClient({ baseUrl: BASE, fetch });
    await api.request("actionQuickTime", { params: { actionId: MATTER }, body: { minutes: 15 } });
    await api.request("actionQuickTime", { params: { actionId: MATTER }, body: { minutes: 15 }, idempotencyKey: undefined });
    const untyped = api.request as unknown as (key: string, input: unknown) => Promise<unknown>;
    await untyped("actionComplete", { params: { actionId: MATTER }, idempotencyKey: KEY });
    expect(calls).toHaveLength(3);
    for (const call of calls) expect(new Headers(call.init.headers).has(IDEMPOTENCY_HEADER)).toBe(false);
  });

  it("never makes a key by itself: two calls without one carry no header and the same body", async () => {
    const { calls, fetch } = stubFetch(() => json({ eventId: MATTER }));
    const api = createApiClient({ baseUrl: BASE, fetch });
    const input = { params: { matterId: MATTER }, body: { occurredOn: "2026-12-16", note: "Σημείωμα" } };
    await api.request("eventCreate", input);
    await api.request("eventCreate", input);
    expect(calls.map((call) => new Headers(call.init.headers).get(IDEMPOTENCY_HEADER))).toEqual([null, null]);
  });
});

describe("errors", () => {
  it("rejects with ApiError carrying status, code, request id and field errors", async () => {
    const { calls, fetch } = stubFetch(() =>
      problem(409, {
        type: "about:blank",
        title: "Matter archived",
        status: 409,
        code: "matter.archived",
        requestId: "req-42",
        errors: [{ path: "note", code: "too_small" }],
      }),
    );
    const api = createApiClient({ baseUrl: BASE, fetch });
    const error = await api
      .request("eventCreate", { params: { matterId: MATTER }, body: { occurredOn: "2026-12-14", note: "x" } })
      .catch((e: unknown) => e);
    expect(isApiError(error)).toBe(true);
    expect(error).toMatchObject({
      status: 409,
      code: "matter.archived",
      requestId: "req-42",
      title: "Matter archived",
      errors: [{ path: "note", code: "too_small" }],
    });
    expect(calls[0]?.init.credentials).toBe("include");
  });

  it("falls back to the status and the request-id header when the body is not a problem", async () => {
    const { fetch } = stubFetch(() => new Response("Bad gateway", { status: 502, headers: { "x-request-id": "req-7" } }));
    const api = createApiClient({ baseUrl: BASE, fetch });
    await expect(api.request("today")).rejects.toMatchObject({ status: 502, code: "http.502", requestId: "req-7" });
  });

  it("maps well-known statuses without a body", async () => {
    for (const [status, code] of [
      [401, "auth.unauthenticated"],
      [403, "auth.forbidden"],
      [404, "not-found"],
      [429, "rate-limited"],
    ] as const) {
      const { fetch } = stubFetch(() => new Response(null, { status }));
      await expect(createApiClient({ baseUrl: BASE, fetch }).request("me")).rejects.toMatchObject({ status, code });
    }
  });

  it("turns a network failure into an ApiError with status 0", async () => {
    const { fetch } = stubFetch(() => Promise.reject(new TypeError("Failed to fetch")));
    const error = await createApiClient({ baseUrl: BASE, fetch })
      .request("me")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 0, code: NETWORK_ERROR_CODE, requestId: "" });
  });

  it("rejects a success answer that is not JSON", async () => {
    const { fetch } = stubFetch(() => new Response("<html>", { status: 200, headers: { "content-type": "text/html" } }));
    await expect(createApiClient({ baseUrl: BASE, fetch }).request("me")).rejects.toMatchObject({ code: INVALID_RESPONSE_CODE });
  });
});

describe("types derived from the route table", () => {
  it("types inputs and outputs per route", async () => {
    const { fetch } = stubFetch(() => json({ demoMode: false, mailEnabled: true, version: "1" }));
    const api = createApiClient({ baseUrl: BASE, fetch });
    const config = await api.request("config");
    expectTypeOf(config.demoMode).toEqualTypeOf<boolean>();
    expectTypeOf(api.request<"meReadySeen">).returns.resolves.toEqualTypeOf<null>();
    expectTypeOf(api.request<"attachmentDownload">).returns.resolves.toEqualTypeOf<Blob>();
    expectTypeOf(api.request<"today">).parameter(1).toEqualTypeOf<{ query?: { scope?: "office" | "me" } } | undefined>();

    const wrong = () => {
      // @ts-expect-error params are required on a route with a path parameter
      void api.request("matterPage");
      // @ts-expect-error quick time accepts 15 or 30 only
      void api.request("actionQuickTime", { params: { actionId: MATTER }, body: { minutes: 20 } });
      // @ts-expect-error a route without a body accepts none
      void api.request("me", { body: {} });
      // @ts-expect-error only a route marked idempotent takes an idempotency key
      void api.request("eventUpdate", { params: { eventId: MATTER }, body: {}, idempotencyKey: "0123456789abcdef" });
      // @ts-expect-error a route without input takes no idempotency key either
      void api.request("me", { idempotencyKey: "0123456789abcdef" });
      // @ts-expect-error the key is a string
      void api.request("actionQuickTime", { params: { actionId: MATTER }, body: { minutes: 15 }, idempotencyKey: 7 });
    };
    expect(typeof wrong).toBe("function");
  });
});

describe("files", () => {
  it("uploads one file as multipart field `file`", async () => {
    const attachment = { id: MATTER, fileName: "Γνωμοδότηση.pdf" };
    const { calls, fetch } = stubFetch(() => json(attachment, 201));
    const api = createApiClient({ baseUrl: BASE, fetch });
    const file = new File([new Uint8Array([37, 80, 68, 70])], "Γνωμοδότηση.pdf", { type: "application/pdf" });
    await expect(api.uploadAttachment(MATTER, file)).resolves.toEqual(attachment);
    expect(calls[0]?.url).toBe(`${BASE}/events/${MATTER}/attachments`);
    expect(calls[0]?.init.method).toBe("POST");
    const form = calls[0]?.init.body as FormData;
    expect(form).toBeInstanceOf(FormData);
    expect((form.get("file") as File).name).toBe("Γνωμοδότηση.pdf");
    expect(new Headers(calls[0]?.init.headers).has("content-type")).toBe(false);
  });

  it("builds download and export URLs", () => {
    const api = createApiClient({ baseUrl: BASE, fetch: vi.fn() as unknown as typeof fetch });
    expect(api.attachmentDownloadUrl(MATTER)).toBe(`${BASE}/attachments/${MATTER}/download`);
    expect(api.clientExportUrl(MATTER)).toBe(`${BASE}/clients/${MATTER}/export`);
    expect(api.url("register", { query: { groupBy: "category" } })).toBe(`${BASE}/register?groupBy=category`);
  });
});
