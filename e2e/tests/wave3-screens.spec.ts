// Wave 3 acceptance, the screens that need a real browser: axe on the wave 3 screens in their open states, the 390 px layout
// of Ημερολόγιο, Οικονομικά and the sections of Ευρετήριο, the forced-colours look of the category index of Νέος φάκελος,
// and the cookies a visit leaves. Read-only on the seeded data: panels and dialogs are opened and never submitted.
// Every screen is first recognised by something only that screen has (its heading, its current sub-navigation link), so a
// route that answers with the not-found page fails on that expectation and not by passing axe on a 404.
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { axeViolations } from "../fixtures/ac/axe";
import { horizontalOverflow, markReadySeen, seededIds, signInButton, signInThroughApi, signInThroughForm } from "../fixtures/ac/session";

test.use({ actionTimeout: 8_000 });

const NOT_FOUND = "Η σελίδα δεν βρέθηκε";
const LEGAL = ["/legal/terms", "/legal/privacy", "/legal/cookies"] as const;
const COUNTED = /^Εκπρόθεσμα\s*\d+$/;
const MONTH = /Δεκέμβριος 2026/;

const h1 = (page: Page): Locator => page.getByRole("heading", { level: 1 });
const notFound = (page: Page): Locator => page.getByRole("heading", { name: NOT_FOUND });
const currentSection = (page: Page, tab: string): Locator => page.locator('a[aria-current="page"]', { hasText: tab });

/** The month view of Ημερολόγιο: its heading names the month. */
async function openCalendar(page: Page): Promise<void> {
  await page.goto("/calendar");
  await expect(h1(page)).toHaveText(MONTH);
}

async function openFinance(page: Page): Promise<void> {
  await page.goto("/finance");
  await expect(h1(page)).toHaveText("Οικονομικά");
}

async function openSection(page: Page, section: "categories" | "templates" | "users" | "audit", tab: string): Promise<void> {
  await page.goto(`/settings/${section}`);
  await expect(currentSection(page, tab), `the sub-navigation marks ${tab} as the current section`).toBeVisible();
  await expect(notFound(page)).toHaveCount(0);
}

test.describe("wave 3 screens in a real browser", () => {
  test("AC-A11Y-4: axe reports no WCAG 2.2 AA violation on /calendar (month, week and with the iCal panel open), /finance with the invoice form open, each section of /settings (the template editor and the invite dialog open), the client deletion dialog and the three legal pages", async ({
    page,
  }) => {
    const ids = await seededIds();
    const report: Record<string, string[]> = {};
    const audit = async (name: string) => {
      report[name] = await axeViolations(page);
    };

    for (const path of LEGAL) {
      const response = await page.goto(path);
      expect(response?.status(), `${path} answers 200 without a session`).toBe(200);
      await expect(h1(page)).toBeVisible();
      await expect(notFound(page)).toHaveCount(0);
      await audit(path);
    }

    await markReadySeen("maria");
    await signInThroughApi(page, "maria");

    await openCalendar(page);
    await audit("/calendar month");
    await page.getByRole("button", { name: "Εβδομάδα" }).or(page.getByRole("radio", { name: "Εβδομάδα" })).first().click();
    await expect(h1(page)).toBeVisible();
    await audit("/calendar week");
    await openCalendar(page);
    await page.getByRole("button", { name: /Συνδρομή iCal/ }).first().click();
    await expect(page.getByRole("button", { name: "Δημιουργία συνδέσμου" })).toBeVisible();
    await audit("/calendar with the iCal panel");

    await openFinance(page);
    await page.getByRole("button", { name: "Καταγραφή τιμολογίου" }).click();
    await expect(page.getByRole("button", { name: "Αποθήκευση", exact: true })).toBeVisible();
    await audit("/finance with the invoice form");

    await openSection(page, "categories", "Κατηγορίες");
    await audit("/settings/categories");
    await openSection(page, "templates", "Πρότυπα");
    await page.getByRole("button", { name: /^Νέο πρότυπο/ }).click();
    await expect(page.getByLabel(/^Όνομα/).first()).toBeVisible();
    await audit("/settings/templates with the editor");
    await openSection(page, "users", "Χρήστες και αμοιβές");
    await page.getByRole("button", { name: /^(Πρόσκληση|Νέος χρήστης)/ }).first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await audit("/settings/users with the invite dialog");
    await openSection(page, "audit", "Καταγραφή πρόσβασης");
    await audit("/settings/audit");

    await page.goto(`/clients/${ids.clients["ΒΟΡΤΥΠ"]}`);
    await expect(h1(page)).toHaveText("Βορειοελλαδική Τυποποίηση Τροφίμων Α.Ε.");
    await page.getByRole("button", { name: "Διαγραφή πελάτη" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await audit("the client deletion dialog");

    expect(Object.keys(report)).toHaveLength(12);
    expect(Object.fromEntries(Object.entries(report).filter(([, found]) => found.length > 0))).toEqual({});
  });

  test("AC-RESP-3: at 390 × 844 /calendar, /finance and each section of /settings are not wider than the viewport and a wide ledger scrolls inside its own container", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await markReadySeen("maria");
    await signInThroughApi(page, "maria");
    const wide: Record<string, number> = {};
    const loose: Record<string, string[]> = {};
    const screens: [string, () => Promise<void>][] = [
      ["/calendar", () => openCalendar(page)],
      ["/finance", () => openFinance(page)],
      ["/settings/categories", () => openSection(page, "categories", "Κατηγορίες")],
      ["/settings/templates", () => openSection(page, "templates", "Πρότυπα")],
      ["/settings/users", () => openSection(page, "users", "Χρήστες και αμοιβές")],
      ["/settings/audit", () => openSection(page, "audit", "Καταγραφή πρόσβασης")],
    ];

    for (const [name, open] of screens) {
      await open();
      wide[name] = await horizontalOverflow(page);
      loose[name] = await page.evaluate(() =>
        Array.from(document.querySelectorAll("table"))
          .filter((table) => table.getBoundingClientRect().width > window.innerWidth)
          .filter((table) => {
            for (let node = table.parentElement; node && node !== document.body; node = node.parentElement) {
              const overflow = getComputedStyle(node).overflowX;
              if (overflow === "auto" || overflow === "scroll") return false;
            }
            return true;
          })
          .map((table) => table.getAttribute("class") ?? "table"),
      );
    }

    expect(Object.keys(wide)).toHaveLength(6);
    expect(Object.fromEntries(Object.entries(wide).filter(([, pixels]) => pixels > 0)), "pixels of sideways scroll of the page").toEqual({});
    expect(Object.fromEntries(Object.entries(loose).filter(([, tables]) => tables.length > 0)), "tables wider than the screen outside a scrolling container").toEqual({});
  });

  test("AC-A11Y-6: with forced colours active the chosen category 'Κληρονομικό' of /matters/new exposes its selected state, has an outline or border of at least 2 px that differs from an unselected category, and axe reports no violation", async ({
    page,
  }) => {
    await page.emulateMedia({ forcedColors: "active" });
    const ids = await seededIds();
    await markReadySeen("maria");
    await signInThroughApi(page, "maria");
    await page.goto(`/matters/new?clientId=${ids.clients["Ραφαηλίδης"]}`);
    const chosen = page.getByRole("radio", { name: /^Κληρονομικό/ });
    const other = page.getByRole("radio", { name: /^Ενοχικό/ });
    await chosen.check();
    await expect(chosen).toBeChecked();
    await expect(other).not.toBeChecked();
    // Neither focus nor the pointer may be what sets the chosen category apart.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.mouse.move(0, 0);

    const outline = (radio: Locator) =>
      radio.evaluate((input) => {
        const card = input.closest("label") ?? input.parentElement;
        const nodes = card ? [card, ...Array.from(card.querySelectorAll("*")).filter((node) => node !== input)] : [];
        let width = 0;
        let style = "none";
        for (const node of nodes) {
          const css = getComputedStyle(node);
          const found = [
            { width: parseFloat(css.outlineWidth), style: css.outlineStyle },
            ...["top", "right", "bottom", "left"].map((side) => ({
              width: parseFloat(css.getPropertyValue(`border-${side}-width`)),
              style: css.getPropertyValue(`border-${side}-style`),
            })),
          ];
          for (const candidate of found) {
            if (candidate.style !== "none" && candidate.style !== "hidden" && candidate.width > width) {
              width = candidate.width;
              style = candidate.style;
            }
          }
        }
        return { width, style };
      });
    const selected = await outline(chosen);
    const unselected = await outline(other);
    expect(selected.width, `outline or border of the chosen category (${selected.style})`).toBeGreaterThanOrEqual(2);
    expect(`${selected.width} ${selected.style}`, "differs from an unselected category").not.toBe(`${unselected.width} ${unselected.style}`);
    expect(await axeViolations(page)).toEqual([]);
  });

  test("AC-LEGAL-2: in a new browser profile the sign-in page, signing in and the five main sections leave no cookie but the session cookie and show no consent banner, and /legal/cookies says that only a strictly necessary session cookie is used", async ({
    page,
  }) => {
    await markReadySeen("maria");
    const banner = async (where: string) => {
      await expect(page.getByRole("dialog"), `no dialog on ${where}`).toHaveCount(0);
      await expect(page.getByRole("alertdialog"), `no alert dialog on ${where}`).toHaveCount(0);
      await expect(page.getByRole("button", { name: /^(Αποδοχή (όλων|των cookies|cookies)|Αποδέχομαι|Συμφωνώ|Συναίνεση|Accept( all)?|Allow( all)?)$/i }), `no consent button on ${where}`).toHaveCount(0);
    };

    await page.goto("/signin");
    await expect(signInButton(page)).toBeVisible();
    expect(await page.context().cookies(), "no cookie before signing in").toEqual([]);
    await banner("/signin");

    await signInThroughForm(page, "maria");
    await expect(page.getByRole("heading", { name: COUNTED })).toBeVisible();
    await banner("/today");

    const sections: [string, () => Promise<void>][] = [
      ["/register", async () => void (await expect(page.getByText("Φ-2026/041").first()).toBeVisible())],
      ["/calendar", async () => void (await expect(h1(page)).toHaveText(MONTH))],
      ["/finance", async () => void (await expect(h1(page)).toHaveText("Οικονομικά"))],
      ["/settings", async () => void (await expect(currentSection(page, "Κατηγορίες")).toBeVisible())],
    ];
    for (const [path, shown] of sections) {
      await page.goto(path);
      await shown();
      await banner(path);
    }

    const names = (await page.context().cookies()).map((cookie) => cookie.name);
    expect(names, "exactly one cookie, the session cookie").toHaveLength(1);
    expect(names[0]).toMatch(/session/i);

    await page.goto("/legal/cookies");
    await expect(h1(page)).toBeVisible();
    await expect(page.locator("main")).toContainText(/(αυστηρ\S*|απολύτως)\s+απαραίτητ/i);
    await expect(page.locator("main")).toContainText(/συνεδρίας|session/i);
  });
});
