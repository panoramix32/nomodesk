// Wave 1 acceptance, sign-in journeys and the account page, against the built web server, the API and the demo seed.
// The seeded users sign in with SEED_USER_PASSWORD (a test value); NP is the user who has never signed in.
import { expect, SEED_PASSWORD, test, USERS } from "../fixtures";
import {
  apiSession,
  fillSignIn,
  markReadySeen,
  openToday,
  seededIds,
  signInButton,
  signInThroughApi,
  signInThroughForm,
  signOutThroughMenu,
} from "../fixtures/ac/session";

test.use({ actionTimeout: 8_000 });

const MATTER_CODE = "Φ-2026/033";
const MATTER_TITLE = "Αποδοχή κληρονομιάς — ακίνητα Πολίχνης και Καλαμαριάς";

test.describe("sign-in and ready screen", () => {
  test("AC-AUTH-14: a visitor opening a matter page is sent to /signin?next=<path> without seeing matter data and lands on the matter after signing in", async ({
    page,
  }) => {
    const matterId = (await seededIds()).matters[MATTER_CODE];
    expect(matterId, `seeded matter ${MATTER_CODE}`).toBeTruthy();
    await markReadySeen("maria");

    const target = `/matters/${matterId}`;
    await page.goto(target);
    await expect(signInButton(page)).toBeVisible();
    const here = new URL(page.url());
    expect(here.pathname).toBe("/signin");
    expect(here.searchParams.get("next")).toBe(target);
    await expect(page.locator("body")).not.toContainText(MATTER_CODE);
    await expect(page.locator("body")).not.toContainText(MATTER_TITLE);

    await fillSignIn(page, "maria");
    await signInButton(page).click();
    await expect(page).toHaveURL(new RegExp(`${target}$`));
    await expect(page.getByRole("heading", { level: 1, name: MATTER_TITLE })).toBeVisible();
  });

  test("AC-AUTH-16: NP signing in for the first time sees 'Το γραφείο σας είναι στημένο' with the counts of the seed and 'Άνοιγμα του Σήμερα' leads to /today", async ({
    page,
  }) => {
    await signInThroughForm(page, "nikos");
    await expect(page.getByRole("heading", { name: /Το γραφείο σας είναι στημένο/ })).toBeVisible();
    for (const count of [/13\s*νομικές κατηγορίες/, /9\s*πρότυπα διαδικασιών/, /18\s*φάκελοι σε 11 πελάτες/]) {
      await expect(page.getByText(count).first()).toBeVisible();
    }
    await openToday(page).click();
    await expect(page).toHaveURL(/\/today$/);
  });

  test("AC-AUTH-17: NP, who has already seen the ready screen, lands directly on /today when he signs in again", async ({
    page,
  }) => {
    await markReadySeen("nikos");
    const visited: string[] = [];
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame()) visited.push(new URL(frame.url()).pathname);
    });
    await signInThroughForm(page, "nikos");
    await expect(page).toHaveURL(/\/today$/);
    await expect(page.getByRole("heading", { name: /^Εκπρόθεσμα\s*\d+$/ })).toBeVisible();
    expect(visited).not.toContain("/ready");
  });
});

test.describe("account", () => {
  test("AC-ACCT-1: choosing 'Αποσύνδεση' from the account menu ends on /signin and /today redirects there again", async ({
    page,
  }) => {
    await signInThroughApi(page, "maria");
    await page.goto("/today");
    await expect(page.getByRole("heading", { name: /^Εκπρόθεσμα\s*\d+$/ })).toBeVisible();

    await signOutThroughMenu(page);
    await expect(page).toHaveURL(/\/signin/);
    await page.goto("/today");
    await expect(page).toHaveURL(/\/signin/);
    await expect(signInButton(page)).toBeVisible();
  });

  test("AC-ACCT-2: changing the password with the current and a new 12-character password entered twice announces 'Ο κωδικός άλλαξε.' and the new password signs in", async ({
    page,
  }) => {
    const changed = "New-test-pw1";
    expect(changed).toHaveLength(12);
    await signInThroughApi(page, "maria");
    await page.goto("/account");

    const current = page.locator('input[autocomplete="current-password"]');
    const fresh = page.locator('input[autocomplete="new-password"]');
    await expect(current).toBeVisible();
    await expect(fresh).toHaveCount(2);
    try {
      await current.fill(SEED_PASSWORD);
      await fresh.nth(0).fill(changed);
      await fresh.nth(1).fill(changed);
      await fresh.nth(1).press("Enter");

      const announced = page.locator('[aria-live], [role="status"], [role="alert"]').filter({ hasText: "Ο κωδικός άλλαξε." });
      await expect(announced.first()).toBeAttached();

      const session = await apiSession("maria", changed);
      await session.context.dispose();
      expect(session.status, "sign-in with the new password").toBe(200);
    } finally {
      // Leave the seeded password as it was for every other test.
      const session = await apiSession("maria", changed);
      if (session.status === 200) {
        await session.context.post("/auth/change-password", {
          data: { currentPassword: changed, newPassword: SEED_PASSWORD },
        });
      }
      await session.context.dispose();
    }
  });

  test("AC-ACCT-3: /account shows MT's name, email, role Εταίρος and office Κέντρο read-only", async ({ page }) => {
    await signInThroughApi(page, "maria");
    await page.goto("/account");
    const main = page.locator("main");
    await expect(main).toContainText("Μαρία Θεοδωρίδου");

    const shown = await main.evaluate((element) =>
      [element.textContent ?? "", ...Array.from(element.querySelectorAll("input")).map((input) => input.value)].join(" "),
    );
    for (const value of ["Μαρία Θεοδωρίδου", USERS.maria.email, "Εταίρος", "Κέντρο"]) {
      expect(shown, value).toContain(value);
    }
    // None of them can be edited: no enabled text field holds them.
    const editable = await main.evaluate((element, values) => {
      return Array.from(element.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea"))
        .filter((field) => !field.readOnly && !field.disabled && !["password", "hidden", "checkbox"].includes(field.type))
        .filter((field) => values.includes(field.value)).length;
    }, ["Μαρία Θεοδωρίδου", USERS.maria.email, "Εταίρος", "Κέντρο"]);
    expect(editable).toBe(0);
  });
});
