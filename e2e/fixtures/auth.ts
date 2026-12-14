import type { Page } from "@playwright/test";
import { API_URL, resolveUser, SEED_PASSWORD, WEB_URL, type UserKey } from "./env";

/**
 * Signs a seeded user in through the API (no UI), so a journey starts where it matters. The session cookie lands in the
 * browser context, which shares it with the web origin (same host, other port). `key` is a person (`maria`, `nikos` …)
 * or a role (`admin`, `lawyer`, `trainee`, `secretary`).
 */
export async function signInAs(page: Page, key: UserKey): Promise<void> {
  const user = resolveUser(key);
  const response = await page.context().request.post(`${API_URL}/auth/sign-in/email`, {
    data: { email: user.email, password: SEED_PASSWORD },
    // The API refuses a cookie-bearing request without an allowed Origin (SPEC §6).
    headers: { origin: WEB_URL },
  });
  if (!response.ok()) throw new Error(`signInAs(${key}) failed: the API answered ${response.status()}`);
}
