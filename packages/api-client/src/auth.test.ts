import { describe, expect, it, vi } from "vitest";
import { authErrorCode, createAuthApi } from "./auth.js";
import { createApiClient } from "./client.js";
import { ApiError } from "./errors.js";

const BASE = "https://api.example.test";

interface Call {
  url: string;
  method: string;
  credentials: RequestCredentials | undefined;
  body: unknown;
}

function stubFetch(answer: (call: Call) => Response) {
  const calls: Call[] = [];
  const fetchStub = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : null;
    const url = request ? request.url : String(input);
    const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
    const rawBody = init?.body ?? (request ? await request.clone().text() : undefined);
    const body = typeof rawBody === "string" && rawBody !== "" ? JSON.parse(rawBody) : undefined;
    const call = { url, method, credentials: init?.credentials ?? request?.credentials, body };
    calls.push(call);
    return answer(call);
  });
  return { calls, fetch: fetchStub as unknown as typeof fetch };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("auth wrappers", () => {
  it("signs in through the allowed Better Auth path with the session cookie", async () => {
    const { calls, fetch } = stubFetch(() => json({ redirect: false, token: "fake-test-token", user: { id: "u1" } }));
    const auth = createAuthApi({ baseUrl: `${BASE}/`, fetch });
    await auth.signIn("maria@example.org", "correct-horse-test-value");
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      url: `${BASE}/auth/sign-in/email`,
      method: "POST",
      credentials: "include",
      body: { email: "maria@example.org", password: "correct-horse-test-value" },
    });
  });

  it("calls the other allowed paths", async () => {
    const { calls, fetch } = stubFetch((call) => (call.url.endsWith("/get-session") ? json(null) : json({ status: true })));
    const auth = createAuthApi({ baseUrl: BASE, fetch });
    await auth.requestPasswordReset("np@example.org", "https://app.example.test/reset-password");
    await auth.resetPassword("reset-token", "twelve-chars-ok");
    await auth.changePassword("old-password-x", "new-password-xy");
    await expect(auth.getSession()).resolves.toBeNull();
    await auth.signOut();
    expect(calls.map((c) => [c.method, c.url.replace(BASE, "")])).toEqual([
      ["POST", "/auth/request-password-reset"],
      ["POST", "/auth/reset-password"],
      ["POST", "/auth/change-password"],
      ["GET", "/auth/get-session"],
      ["POST", "/auth/sign-out"],
    ]);
    expect(calls[0]?.body).toEqual({ email: "np@example.org", redirectTo: "https://app.example.test/reset-password" });
    expect(calls[1]?.body).toEqual({ token: "reset-token", newPassword: "twelve-chars-ok" });
    expect(calls[2]?.body).toEqual({
      currentPassword: "old-password-x",
      newPassword: "new-password-xy",
      revokeOtherSessions: true,
    });
    expect(calls.every((c) => c.credentials === "include")).toBe(true);
  });

  it("rejects with ApiError on a refused sign-in", async () => {
    const { fetch } = stubFetch(() => json({ code: "INVALID_EMAIL_OR_PASSWORD", message: "Invalid email or password" }, 401));
    const error = await createAuthApi({ baseUrl: BASE, fetch })
      .signIn("maria@example.org", "wrong")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 401, code: "auth.invalid-email-or-password" });
  });

  it("keeps problem codes and request ids sent by the API", async () => {
    const { fetch } = stubFetch(() => json({ code: "rate-limited", requestId: "req-9" }, 429));
    await expect(createAuthApi({ baseUrl: BASE, fetch }).signIn("a@example.org", "x")).rejects.toMatchObject({
      status: 429,
      code: "rate-limited",
      requestId: "req-9",
    });
  });

  it("is part of the API client", async () => {
    const { calls, fetch } = stubFetch(() => json({ status: true }));
    await createApiClient({ baseUrl: BASE, fetch }).signOut();
    expect(calls[0]?.url).toBe(`${BASE}/auth/sign-out`);
  });
});

describe("auth error codes", () => {
  it("maps Better Auth codes and bare statuses", () => {
    expect(authErrorCode(401, "INVALID_EMAIL_OR_PASSWORD")).toBe("auth.invalid-email-or-password");
    expect(authErrorCode(400, "PASSWORD_TOO_SHORT")).toBe("auth.password-too-short");
    expect(authErrorCode(409, "mail.disabled")).toBe("mail.disabled");
    expect(authErrorCode(429, undefined)).toBe("rate-limited");
    expect(authErrorCode(401, "")).toBe("auth.unauthenticated");
    expect(authErrorCode(500, null)).toBe("auth.http-500");
  });
});
