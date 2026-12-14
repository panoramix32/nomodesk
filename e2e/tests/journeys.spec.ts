// Wave 1 acceptance, the magic-moment journeys and the smoke journey that also runs in WebKit (the Safari smoke project
// selects the tests tagged @smoke). A user who has never signed in is ES; a user who has is MT (ready screen marked seen).
import { expect, test } from "../fixtures";
import {
  fillSignIn,
  markReadySeen,
  openToday,
  signInButton,
  signOutThroughMenu,
} from "../fixtures/ac/session";

test.use({ actionTimeout: 8_000 });

const VORTYP = "Βορειοελλαδική Τυποποίηση Τροφίμων Α.Ε.";

test.describe("magic moment", () => {
  test("AC-MAGIC-1: a first-time user reaches a client card with its active and archived matters in 3 clicks within 10 seconds", async ({
    page,
  }) => {
    await page.goto("/signin");
    await fillSignIn(page, "eleni");

    const started = Date.now();
    await signInButton(page).click(); // click 1
    await openToday(page).click(); // click 2
    await page.getByRole("link", { name: "ΒΟΡΤΥΠ", exact: true }).first().click(); // click 3

    await expect(page.getByRole("heading", { level: 1, name: VORTYP })).toBeVisible();
    for (const code of ["Φ-2026/041", "Φ-2026/057", "Φ-2025/112", "Φ-2024/088"]) {
      await expect(page.getByText(code).first()).toBeVisible();
    }
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  test("AC-MAGIC-2: for a user who has signed in before the three Σήμερα sections with their counts are visible within 3 seconds of submitting the form", async ({
    page,
  }) => {
    await markReadySeen("maria");
    await page.goto("/signin");
    await fillSignIn(page, "maria");

    const started = Date.now();
    await signInButton(page).click();
    await expect(page.getByRole("heading", { name: /^Εκπρόθεσμα\s*2$/ })).toBeVisible({ timeout: 3_000 });
    await expect(page.getByRole("heading", { name: /^Σήμερα\s*6$/ })).toBeVisible({ timeout: 3_000 });
    await expect(page.getByRole("heading", { name: /^Επόμενες 4 ημέρες\s*11$/ })).toBeVisible({ timeout: 3_000 });
    expect(Date.now() - started).toBeLessThanOrEqual(3_000);
  });
});

test.describe("smoke journey", () => {
  test("AC-NFR-4: the smoke journey signs in, opens Σήμερα, Φάκελοι, a client card and a matter page and signs out @smoke", async ({
    page,
  }) => {
    await markReadySeen("maria");
    await page.goto("/signin");
    await fillSignIn(page, "maria");
    await signInButton(page).click();

    await expect(page).toHaveURL(/\/today$/);
    await expect(page.getByRole("heading", { name: /^Εκπρόθεσμα\s*\d+$/ })).toBeVisible();

    await page.getByRole("navigation", { name: "Κύρια πλοήγηση" }).getByRole("link", { name: "Φάκελοι" }).click();
    await expect(page).toHaveURL(/\/register$/);
    await page.getByRole("link", { name: VORTYP }).first().click();

    await expect(page).toHaveURL(/\/clients\/[^/]+$/);
    await expect(page.getByRole("heading", { level: 1, name: VORTYP })).toBeVisible();
    await page.getByRole("link", { name: /Φ-2026\/041/ }).first().click();

    await expect(page).toHaveURL(/\/matters\/[^/]+$/);
    await expect(page.getByRole("heading", { level: 1, name: /Καταγγελία σύμβασης αποκλειστικής διανομής/ })).toBeVisible();

    await signOutThroughMenu(page);
    await expect(page).toHaveURL(/\/signin/);
    await expect(signInButton(page)).toBeVisible();
  });
});
