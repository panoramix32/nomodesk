// Smoke checks of the harness itself: the built web server is up, serves the not-found page and passes axe. They run before
// any feature page exists. (The tests-first journeys live in e2e/tests/.)
import { expect, expectNoAxeViolations, test } from "./index";

test.describe("harness smoke @smoke", () => {
  test("the web server answers its health route", async ({ request }) => {
    const response = await request.get("/healthz");
    expect(response.status()).toBe(200);
    expect(await response.json()).toMatchObject({ status: "ok" });
  });

  test("an unknown path shows the not-found page with a nonce CSP and no axe violations @a11y", async ({ page }) => {
    const response = await page.goto("/den-yparxei");
    expect(response?.status()).toBe(404);
    const csp = response?.headers()["content-security-policy"] ?? "";
    expect(csp).toMatch(/script-src[^;]*'nonce-/);
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test("the skip link is the first tab stop and moves focus to main", async ({ page }) => {
    await page.goto("/den-yparxei");
    await page.keyboard.press("Tab");
    const skip = page.locator("a.skip");
    await expect(skip).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("main#main")).toBeFocused();
  });

  test("nothing on the page requests a third-party origin", async ({ page, baseURL }) => {
    const foreign: string[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (!["data:", "blob:"].includes(url.protocol) && url.origin !== new URL(baseURL ?? "http://localhost").origin) {
        foreign.push(request.url());
      }
    });
    // "load" waits for every stylesheet, script and image the HTML links to, which is where a third party would show up.
    await page.goto("/den-yparxei", { waitUntil: "load" });
    await expect(page.locator("main#main")).toBeVisible();
    expect(foreign).toEqual([]);
  });

  test("the not-found page does not scroll sideways at 390px", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/den-yparxei");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
