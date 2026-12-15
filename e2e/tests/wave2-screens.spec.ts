// Wave 2 acceptance, the screens that need a real browser: the header with a long practice name, the 390 px layout of the
// new screens, axe on the new screens, and the three seconds of the lookup. Read-only on the seeded data.
import type { Page } from "@playwright/test";
import { expect, test, API_URL } from "../fixtures";
import { axeViolations } from "../fixtures/ac/axe";
import { horizontalOverflow, markReadySeen, seededIds, signInThroughApi } from "../fixtures/ac/session";

test.use({ actionTimeout: 8_000 });

const lookupButton = (page: Page) => page.getByRole("button", { name: /Πελάτης ή φάκελος/ });
const LONG_NAME = `${"Δικηγορικό Γραφείο Θεοδωρίδου Παπαδάκη Μπέη Λαζαρίδη και Συνεργάτες Θεσσαλονίκης Ε.Ε. ".slice(0, 79)}Ω`;

async function openLookup(page: Page): Promise<void> {
  await page.goto("/today");
  await expect(page.getByRole("heading", { name: /^Εκπρόθεσμα\s*\d+$/ })).toBeVisible();
  await lookupButton(page).click();
  await expect(page.getByRole("dialog")).toBeVisible();
}

async function openChainEditor(page: Page, matterId: string): Promise<void> {
  await page.goto(`/matters/${matterId}`);
  await page.getByRole("button", { name: "Επεξεργασία", exact: true }).click();
  await expect(page.getByRole("button", { name: "Τέλος επεξεργασίας" })).toBeVisible();
}

async function openNewMatterWithPreview(page: Page, clientId: string): Promise<void> {
  await page.goto(`/matters/new?clientId=${clientId}`);
  await page.getByRole("radio", { name: /^Κληρονομικό/ }).check();
  await expect(page.getByRole("complementary", { name: "Θα ανοίξει ως" })).toBeVisible();
}

test.describe("wave 2 screens in a real browser", () => {
  test("AC-NAV-4: the header link reads 'Nomodesk' and the practice name, makes no request to /practice/summary, never widens the page at 390 px and cuts an 80-character name with an ellipsis without growing the header", async ({
    page,
  }) => {
    await markReadySeen("maria");
    await signInThroughApi(page, "maria");
    const summaryRequests: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/practice/summary") summaryRequests.push(request.url());
    });
    expect(LONG_NAME).toHaveLength(80);

    const cases = [
      { label: "short name at 1440", name: "Θεοδωρίδου & Συνεργάτες", width: 1440 },
      { label: "short name at 390", name: "Θεοδωρίδου & Συνεργάτες", width: 390 },
      { label: "long name at 390", name: LONG_NAME, width: 390 },
    ];
    const heights: Record<string, number> = {};
    const problems: string[] = [];
    for (const item of cases) {
      await page.unroute(`${API_URL}/me`).catch(() => undefined);
      await page.route(`${API_URL}/me`, async (route) => {
        const response = await route.fetch();
        const body = (await response.json()) as { practice: { name: string } };
        await route.fulfill({ response, json: { ...body, practice: { ...body.practice, name: item.name } } });
      });
      await page.setViewportSize({ width: item.width, height: item.width === 1440 ? 900 : 844 });
      await page.goto("/today");
      await expect(page.getByRole("heading", { name: /^Εκπρόθεσμα\s*\d+$/ })).toBeVisible();
      const link = page.locator('header a[href="/today"]').first();
      await expect(link).toContainText("Nomodesk");
      await expect(link).toContainText(item.name.slice(0, 20));
      const text = ((await link.innerText()).replace(/\s+/g, " ")).trim();
      if (!/^Nomodesk\s+\S/.test(text)) problems.push(`${item.label}: link reads "${text}"`);
      if ((await horizontalOverflow(page)) > 0 && item.width === 390) problems.push(`${item.label}: page wider than the viewport`);
      if (item.width === 390) {
        // The practice name is really on screen: a box a reader can see, inside the viewport (not squeezed to 0-1 px).
        const office = await link.getByText(item.name.slice(0, 20)).first().boundingBox();
        if (!office) problems.push(`${item.label}: the practice name has no box`);
        else {
          if (office.width < 40) problems.push(`${item.label}: practice name only ${office.width}px wide`);
          if (office.height <= 0) problems.push(`${item.label}: practice name has no height`);
          if (office.x < 0 || office.x + office.width > item.width) problems.push(`${item.label}: practice name outside the viewport`);
        }
      }
      heights[item.label] = (await page.locator("header").first().boundingBox())?.height ?? -1;

      if (item.name === LONG_NAME) {
        const cut = await link.evaluate((anchor) => {
          const leaf = Array.from(anchor.querySelectorAll("*")).find((node) => node.children.length === 0 && (node.textContent ?? "").includes("Δικηγορικό")) as HTMLElement | undefined;
          for (let node: HTMLElement | null = leaf ?? null; node && anchor.contains(node); node = node.parentElement) {
            const style = getComputedStyle(node);
            if (style.textOverflow === "ellipsis" && style.whiteSpace === "nowrap") return node.scrollWidth > node.clientWidth;
          }
          return false;
        });
        if (!cut) problems.push("long name: not one line cut with an ellipsis");
        if (heights[item.label] > (heights["short name at 390"] ?? 0)) problems.push("long name: header taller than with the short name");
      }
    }
    expect(problems).toEqual([]);
    expect(summaryRequests).toEqual([]);
  });

  test("AC-RESP-2: at 390 × 844 the lookup fills the screen, Νέος πελάτης, Νέος φάκελος and a chain in edit mode are not wider than the viewport, and the preview sits below the form", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const ids = await seededIds();
    await markReadySeen("maria");
    await signInThroughApi(page, "maria");
    const overflow: Record<string, number> = {};

    await openLookup(page);
    const box = await page.getByRole("dialog").boundingBox();
    expect(box?.width ?? 0, "lookup width").toBeGreaterThanOrEqual(388);
    expect(box?.height ?? 0, "lookup height").toBeGreaterThanOrEqual(840);
    overflow["lookup"] = await horizontalOverflow(page);

    await page.goto("/clients/new");
    await expect(page.getByRole("textbox", { name: /^Ονοματεπώνυμο ή επωνυμία/ })).toBeVisible();
    overflow["new client"] = await horizontalOverflow(page);

    await openNewMatterWithPreview(page, ids.clients["Ραφαηλίδης"] as string);
    overflow["new matter"] = await horizontalOverflow(page);
    const preview = await page.getByRole("complementary", { name: "Θα ανοίξει ως" }).boundingBox();
    const form = await page.getByRole("textbox", { name: /^Αντικείμενο/ }).boundingBox();
    expect(preview?.y ?? 0, "the preview starts below the form fields").toBeGreaterThan((form?.y ?? 0) + (form?.height ?? 0));

    await openChainEditor(page, ids.matters["Φ-2026/033"] as string);
    overflow["chain in edit mode"] = await horizontalOverflow(page);

    expect(Object.fromEntries(Object.entries(overflow).filter(([, pixels]) => pixels > 0))).toEqual({});
    expect(Object.keys(overflow)).toHaveLength(4);
  });

  test("AC-A11Y-3: axe reports no WCAG 2.2 AA violation on the open lookup, the Σήμερα composer with the picker open, the matter composer, Νέος πελάτης with errors, Νέος φάκελος with a preview and a chain in edit mode", async ({
    page,
  }) => {
    const ids = await seededIds();
    await markReadySeen("maria");
    await signInThroughApi(page, "maria");
    const report: Record<string, string[]> = {};

    await openLookup(page);
    report["lookup"] = await axeViolations(page);

    await page.goto("/today?log=1");
    await expect(page.getByRole("combobox", { name: /Σε ποιον φάκελο/ })).toBeVisible();
    report["today composer"] = await axeViolations(page);

    await page.goto(`/matters/${ids.matters["Φ-2026/033"]}`);
    await page.getByRole("button", { name: /^Τι έγινε στον φάκελο;/ }).click();
    await expect(page.getByRole("textbox", { name: "Κείμενο εγγραφής" })).toBeVisible();
    report["matter composer"] = await axeViolations(page);

    await page.goto("/clients/new");
    await page.getByRole("textbox", { name: /^ΑΦΜ/ }).fill("12345");
    await page.getByRole("button", { name: "Αποθήκευση", exact: true }).click();
    await expect(page.locator('[aria-invalid="true"]').first()).toBeVisible();
    report["new client with errors"] = await axeViolations(page);

    await openNewMatterWithPreview(page, ids.clients["Ραφαηλίδης"] as string);
    report["new matter with preview"] = await axeViolations(page);

    await openChainEditor(page, ids.matters["Φ-2026/033"] as string);
    report["chain in edit mode"] = await axeViolations(page);

    expect(Object.keys(report)).toHaveLength(6);
    expect(Object.fromEntries(Object.entries(report).filter(([, found]) => found.length > 0))).toEqual({});
  });

  test("AC-MAGIC-3: on Σήμερα, '/', 'βορ' and Enter show the client card of ΒΟΡΤΥΠ with 2 active and 2 archived matters within 3 seconds of the first key", async ({
    page,
  }) => {
    await markReadySeen("maria");
    await signInThroughApi(page, "maria");
    await page.goto("/today");
    await expect(page.getByRole("heading", { name: /^Εκπρόθεσμα\s*\d+$/ })).toBeVisible();

    await page.keyboard.press("/");
    await page.keyboard.type("βορ");
    await page.keyboard.press("Enter");

    await expect(page.getByRole("heading", { level: 1, name: "Βορειοελλαδική Τυποποίηση Τροφίμων Α.Ε." })).toBeVisible({ timeout: 3_000 });
    await expect(page.getByText(/2 ενεργοί φάκελοι, 2 αρχειοθετημένοι/)).toBeVisible({ timeout: 3_000 });
  });
});
