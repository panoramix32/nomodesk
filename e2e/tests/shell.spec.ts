// Wave 1 acceptance, the app shell and the non-functional budgets of the first screens: navigation at two widths,
// what the browser contacts and stores, JavaScript weight, and the Lighthouse scores of the sign-in page.
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium, type Page } from "@playwright/test";
import { API_URL, expect, SEED_PASSWORD, test, WEB_URL, resolveUser } from "../fixtures";
import {
  control,
  fillSignIn,
  horizontalOverflow,
  markReadySeen,
  seededIds,
  signInButton,
  signInThroughApi,
} from "../fixtures/ac/session";

test.use({ actionTimeout: 8_000 });

const COUNTED = /^Εκπρόθεσμα\s*\d+$/;

test.describe("navigation", () => {
  test("AC-NAV-1: at 1440 px pressing 'Φάκελοι' opens /register, marks the link current, focuses main and the Nomodesk mark links to /today", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signInThroughApi(page, "maria");
    await page.goto("/today");
    const nav = page.getByRole("navigation", { name: "Κύρια πλοήγηση" });
    await nav.getByRole("link", { name: "Φάκελοι" }).click();

    await expect(page).toHaveURL(/\/register$/);
    await expect(nav.getByRole("link", { name: "Φάκελοι" })).toHaveAttribute("aria-current", "page");
    await expect(page.locator("main")).toBeFocused();
    await expect(page.getByRole("link", { name: /^Nomodesk/ }).first()).toHaveAttribute("href", /\/today\/?$/);
  });

  test("AC-NAV-2: at 390 px the 'Μενού' button reports aria-expanded and shows the destinations, 'Ο λογαριασμός μου' and 'Αποσύνδεση' without horizontal scrolling", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signInThroughApi(page, "maria");
    await page.goto("/today");
    const menu = page.getByRole("button", { name: "Μενού" });
    await expect(menu).toBeVisible();
    await menu.click();
    await expect(menu).toHaveAttribute("aria-expanded", "true");

    const nav = page.getByRole("navigation", { name: "Κύρια πλοήγηση" });
    const items = [
      nav.getByRole("link", { name: "Σήμερα" }),
      nav.getByRole("link", { name: "Φάκελοι" }),
      control(page, "Ο λογαριασμός μου"),
      control(page, "Αποσύνδεση"),
    ];
    for (const item of items) {
      await expect(item).toBeVisible();
      const box = await item.boundingBox();
      expect(box, "the item has a box").not.toBeNull();
      expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 0) <= 390, "the item lies inside the viewport").toBe(true);
    }
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });
});

test.describe("what the browser contacts and stores", () => {
  test("AC-SEC-6: after signing in and visiting Σήμερα, Φάκελοι, a client card and a matter page every request went to the web or API origin and the only cookie is the session cookie", async ({
    page,
  }) => {
    const ids = await seededIds();
    await markReadySeen("maria");
    const allowed = new Set([new URL(WEB_URL).origin, new URL(API_URL).origin]);
    const foreign: string[] = [];
    let seen = 0;
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (!["http:", "https:", "ws:", "wss:"].includes(url.protocol)) return;
      seen += 1;
      if (!allowed.has(url.origin)) foreign.push(request.url());
    });

    await page.goto("/signin");
    await fillSignIn(page, "maria");
    await signInButton(page).click();
    await expect(page).toHaveURL(/\/today$/);
    await expect(page.getByRole("heading", { name: COUNTED })).toBeVisible();
    await page.goto("/register", { waitUntil: "load" });
    await expect(page.getByText("Φ-2026/041").first()).toBeVisible();
    await page.goto(`/clients/${ids.clients["ΒΟΡΤΥΠ"]}`, { waitUntil: "load" });
    await expect(page.getByRole("heading", { level: 1, name: "Βορειοελλαδική Τυποποίηση Τροφίμων Α.Ε." })).toBeVisible();
    await page.goto(`/matters/${ids.matters["Φ-2026/041"]}`, { waitUntil: "load" });
    await expect(page.getByText("Φ-2026/041").first()).toBeVisible();

    expect(seen).toBeGreaterThan(0);
    expect(foreign).toEqual([]);
    const cookies = await page.context().cookies();
    expect(cookies.map((cookie) => cookie.name)).toHaveLength(1);
    expect(cookies[0]?.name).toMatch(/session/i);
    expect(cookies[0]?.httpOnly).toBe(true);
  });
});

/** Bytes of JavaScript the browser downloaded while `visit` ran (compressed body sizes, as transferred). */
async function transferredScriptBytes(page: Page, visit: () => Promise<void>): Promise<number> {
  const sizes: Promise<number>[] = [];
  page.on("response", (response) => {
    if (response.request().resourceType() === "script") {
      sizes.push(response.request().sizes().then((size) => size.responseBodySize));
    }
  });
  await visit();
  await page.waitForLoadState("networkidle");
  return (await Promise.all(sizes)).reduce((total, size) => total + size, 0);
}

test.describe("weight of the first screens", () => {
  test("AC-NFR-3: with an empty cache /signin loads at most 250 kB of compressed JavaScript and /today at most 450 kB", async ({
    browser,
  }) => {
    const options = { baseURL: WEB_URL, locale: "el-GR", timezoneId: "Europe/Athens" };

    const anonymous = await browser.newContext(options);
    const signInPage = await anonymous.newPage();
    const signInBytes = await transferredScriptBytes(signInPage, async () => {
      await signInPage.goto("/signin");
      await expect(signInButton(signInPage)).toBeVisible();
    });
    await anonymous.close();
    expect(signInBytes, "bytes of JavaScript for /signin").toBeGreaterThan(0);
    expect(signInBytes).toBeLessThanOrEqual(250_000);

    const signedIn = await browser.newContext(options);
    try {
      const response = await signedIn.request.post(`${API_URL}/auth/sign-in/email`, {
        data: { email: resolveUser("maria").email, password: SEED_PASSWORD },
        headers: { origin: WEB_URL },
      });
      expect(response.status(), "API sign-in of maria").toBe(200);
      const todayPage = await signedIn.newPage();
      const todayBytes = await transferredScriptBytes(todayPage, async () => {
        await todayPage.goto("/today");
        await expect(todayPage.getByRole("heading", { name: COUNTED })).toBeVisible();
      });
      expect(todayBytes, "bytes of JavaScript for /today").toBeGreaterThan(0);
      expect(todayBytes).toBeLessThanOrEqual(450_000);
    } finally {
      await signedIn.close();
    }
  });

  test("AC-NFR-5: Lighthouse (desktop preset, median of 3 runs) scores /signin at least 90 for performance, accessibility and best practices", async () => {
    test.setTimeout(300_000);
    const script = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), "..", "lighthouse.mjs")).href;
    type Runner = (url: string, options: { port: number }) => Promise<{ performance: number; accessibility: number; bestPractices: number }>;
    const loaded = (await import(script).catch(() => null)) as { runLighthouse?: Runner } | null;
    expect(typeof loaded?.runLighthouse, "e2e/lighthouse.mjs exports runLighthouse").toBe("function");

    const port = await new Promise<number>((resolve, reject) => {
      const probe = createServer();
      probe.once("error", reject);
      probe.listen(0, () => {
        const address = probe.address();
        probe.close(() => resolve(typeof address === "object" && address ? address.port : 0));
      });
    });
    const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
    const browser = await chromium.launch({
      ...(executablePath ? { executablePath } : {}),
      args: [`--remote-debugging-port=${port}`],
    });
    try {
      const scores = await (loaded?.runLighthouse as Runner)(`${WEB_URL}/signin`, { port });
      expect(scores.performance).toBeGreaterThanOrEqual(90);
      expect(scores.accessibility).toBeGreaterThanOrEqual(90);
      expect(scores.bestPractices).toBeGreaterThanOrEqual(90);
    } finally {
      await browser.close();
    }
  });
});
