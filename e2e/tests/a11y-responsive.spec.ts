// Wave 1 acceptance, accessibility (axe, WCAG 2.2 AA) and the 390 px layout of the first screens, on seeded data.
import { expect, test } from "../fixtures";
import { axeViolations } from "../fixtures/ac/axe";
import {
  horizontalOverflow,
  markReadySeen,
  openToday,
  seededIds,
  signInButton,
  signInThroughApi,
  signInThroughForm,
} from "../fixtures/ac/session";

test.use({ actionTimeout: 8_000 });

const VORTYP = "Βορειοελλαδική Τυποποίηση Τροφίμων Α.Ε.";
const COUNTED = /^Εκπρόθεσμα\s*\d+$/;

test.describe("accessibility and small screens", () => {
  test("AC-A11Y-2: axe reports no WCAG 2.2 AA violation on /signin, the ready screen, /today, /register, a client card, a matter page and /account", async ({
    page,
  }) => {
    const ids = await seededIds();
    const report: Record<string, string[]> = {};
    const audit = async (name: string) => {
      report[name] = await axeViolations(page);
    };

    await page.goto("/signin");
    await expect(signInButton(page)).toBeVisible();
    await audit("/signin");

    // AP has never signed in: her first sign-in shows the ready screen.
    await signInThroughForm(page, "anna");
    await expect(page.getByRole("heading", { name: /Το γραφείο σας είναι στημένο/ })).toBeVisible();
    await audit("ready screen");
    await openToday(page).click();

    await expect(page).toHaveURL(/\/today$/);
    await expect(page.getByRole("heading", { name: COUNTED })).toBeVisible();
    await audit("/today");

    await page.goto("/register");
    await expect(page.getByRole("heading", { name: VORTYP })).toBeVisible();
    await audit("/register");

    await page.goto(`/clients/${ids.clients["ΒΟΡΤΥΠ"]}`);
    await expect(page.getByRole("heading", { level: 1, name: VORTYP })).toBeVisible();
    await audit("client card");

    await page.goto(`/matters/${ids.matters["Φ-2026/033"]}`);
    await expect(page.getByRole("heading", { level: 1, name: /Αποδοχή κληρονομιάς/ })).toBeVisible();
    await audit("matter page");

    await page.goto("/account");
    await expect(page.locator("main")).toContainText("Άννα Πετρίδου");
    await audit("/account");

    const failing = Object.fromEntries(Object.entries(report).filter(([, found]) => found.length > 0));
    expect(Object.keys(report)).toHaveLength(7);
    expect(failing).toEqual({});
  });

  test("AC-RESP-1: at 390 × 844 no first screen is wider than the viewport and a link at the top of /today jumps to 'Καταγράφηκαν σήμερα'", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const ids = await seededIds();
    await markReadySeen("maria");
    const overflow: Record<string, number> = {};

    await page.goto("/signin");
    await expect(signInButton(page)).toBeVisible();
    overflow["/signin"] = await horizontalOverflow(page);

    await signInThroughApi(page, "maria");
    const screens: [string, string, () => Promise<void>][] = [
      ["/today", "/today", async () => void (await expect(page.getByRole("heading", { name: COUNTED })).toBeVisible())],
      ["/register", "/register", async () => void (await expect(page.getByText("Φ-2026/041").first()).toBeVisible())],
      [
        "client card",
        `/clients/${ids.clients["ΒΟΡΤΥΠ"]}`,
        async () => void (await expect(page.getByRole("heading", { level: 1, name: VORTYP })).toBeVisible()),
      ],
      [
        "matter page",
        `/matters/${ids.matters["Φ-2026/033"]}`,
        async () => void (await expect(page.getByRole("heading", { level: 1, name: /Αποδοχή κληρονομιάς/ })).toBeVisible()),
      ],
    ];
    for (const [name, path, ready] of screens) {
      await page.goto(path);
      await ready();
      overflow[name] = await horizontalOverflow(page);
    }
    expect(Object.keys(overflow)).toHaveLength(5);
    for (const [name, pixels] of Object.entries(overflow)) {
      expect(pixels, `horizontal overflow of ${name}`).toBeLessThanOrEqual(0);
    }

    // The jump link sits above the first section and brings the logged-today panel into view.
    await page.goto("/today");
    await expect(page.getByRole("heading", { name: COUNTED })).toBeVisible();
    const jump = page.getByRole("link", { name: /Καταγράφηκαν σήμερα/ }).first();
    await expect(jump).toBeVisible();
    const jumpBox = await jump.boundingBox();
    const firstSection = await page.getByRole("heading", { name: COUNTED }).boundingBox();
    expect(jumpBox?.y ?? Infinity).toBeLessThan(firstSection?.y ?? 0);
    await jump.click();
    await expect(page.getByRole("heading", { name: "Καταγράφηκαν σήμερα" })).toBeInViewport();
  });
});
