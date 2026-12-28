// CR-001, tests first: the auth client's request URLs when the API is served under a path prefix (one domain, `/api`).
// The fetch is injected and only records URLs; no network.
import { describe, expect, it } from "vitest";
import { createAuthApi, type AuthApi } from "../../src/auth.js";
import { createApiClient } from "../../src/client.js";

/** Records every requested URL and answers each call successfully, so only the URL is under test. */
function recordingFetch() {
  const urls: string[] = [];
  const fetchStub = async (input: RequestInfo | URL) => {
    const url = input instanceof Request ? input.url : String(input);
    urls.push(url);
    const body = url.endsWith("/get-session") ? null : { status: true };
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  };
  return { urls, fetch: fetchStub as unknown as typeof fetch };
}

/** One call of each AuthApi method with the path it must request below `<base>/auth/`. */
const CALLS: Array<{ path: string; run: (auth: AuthApi) => Promise<unknown> }> = [
  { path: "sign-in/email", run: (auth) => auth.signIn("maria@example.org", "correct-horse-test-value") },
  { path: "sign-out", run: (auth) => auth.signOut() },
  { path: "request-password-reset", run: (auth) => auth.requestPasswordReset("np@example.org", "https://h/reset-password") },
  { path: "reset-password", run: (auth) => auth.resetPassword("reset-token-test", "twelve-chars-ok") },
  { path: "change-password", run: (auth) => auth.changePassword("old-password-test", "new-password-test") },
  { path: "get-session", run: (auth) => auth.getSession() },
];

async function requestedBy(baseUrl: string): Promise<string[]> {
  const { urls, fetch } = recordingFetch();
  const auth = createAuthApi({ baseUrl, fetch });
  for (const call of CALLS) await call.run(auth);
  return urls;
}

const expectedUnder = (base: string): string[] => CALLS.map((call) => `${base}/auth/${call.path}`);

describe("AC-AUTH-23: auth request URLs with and without a path prefix", () => {
  it("AC-AUTH-23: for the base URLs https://h, https://h/api and https://h/api/ every auth wrapper requests exactly the base without a trailing slash, then /auth and the Better Auth path", async () => {
    const requested = {
      "https://h": await requestedBy("https://h"),
      "https://h/api": await requestedBy("https://h/api"),
      "https://h/api/": await requestedBy("https://h/api/"),
    };

    expect(requested, "URLs requested per base URL").toEqual({
      "https://h": expectedUnder("https://h"),
      "https://h/api": expectedUnder("https://h/api"),
      "https://h/api/": expectedUnder("https://h/api"),
    });
  });

  it("AC-AUTH-23: the API client built on a base URL with /api signs in and out under /api/auth", async () => {
    const { urls, fetch } = recordingFetch();
    const client = createApiClient({ baseUrl: "https://h/api", fetch });
    await client.signIn("maria@example.org", "correct-horse-test-value");
    await client.signOut();

    expect(urls, "URLs requested by the API client").toEqual(["https://h/api/auth/sign-in/email", "https://h/api/auth/sign-out"]);
  });
});
