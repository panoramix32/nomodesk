// Wave 0 acceptance against the built standalone web server and a real browser.
import { API_URL, expect, test } from "../fixtures";

test.describe("AC-SEC-4: CSP of the not-found page", () => {
  test("AC-SEC-4: script-src holds a nonce and no unsafe-inline, frame-ancestors is none, connect-src is self plus the API origin", async ({
    request,
  }) => {
    const response = await request.get("/den-yparxei");
    const csp = response.headers()["content-security-policy"] ?? "";
    expect(csp, "a Content-Security-Policy header is present").not.toBe("");
    const directive = (name: string): string[] | undefined => {
      const entry = csp
        .split(";")
        .map((part) => part.trim())
        .find((part) => part === name || part.startsWith(`${name} `));
      return entry?.split(/\s+/).slice(1);
    };
    const script = directive("script-src");
    expect(script, "script-src directive").toBeDefined();
    expect(script?.some((source) => /^'nonce-[A-Za-z0-9+/=_-]{8,}'$/.test(source))).toBe(true);
    expect(script).not.toContain("'unsafe-inline'");
    expect(directive("frame-ancestors")).toEqual(["'none'"]);
    const connect = directive("connect-src") ?? [];
    expect([...connect].sort()).toEqual(["'self'", new URL(API_URL).origin].sort());
  });
});

test.describe("AC-UX-1: not-found page", () => {
  test("AC-UX-1: /den-yparxei answers 404 with the Greek heading and a link to Σήμερα", async ({ page }) => {
    const response = await page.goto("/den-yparxei");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Η σελίδα δεν βρέθηκε" })).toBeVisible();
    const link = page.getByRole("link", { name: "Σήμερα" });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("href", /\/today\/?$/);
  });
});

test.describe("AC-A11Y-1: skip link", () => {
  test("AC-A11Y-1: the first Tab focuses the skip link and Enter moves focus to main", async ({ page }) => {
    await page.goto("/den-yparxei");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Μετάβαση στο περιεχόμενο" });
    await expect(skip).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("main")).toBeFocused();
  });
});
