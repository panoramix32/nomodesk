// Wave 4 acceptance, the one criterion that needs a real browser across the two origins: the header of the Idempotency-Key
// leaves the browser on a one-click time request and the API lets it through its preflight. It writes 15 minutes on one step of
// the seeded database of the run (the step "Τελικό σχέδιο σύμβασης εκτελούντος — εργαστήριο αναλύσεων" of Φ-2026/051), which
// no other spec reads afterwards: this file runs last, after the wave 3 specs.
import { expect, test } from "../fixtures";
import { markReadySeen, signInThroughApi } from "../fixtures/ac/session";

test.use({ actionTimeout: 8_000 });

const FINAL_DRAFT = "Τελικό σχέδιο σύμβασης εκτελούντος — εργαστήριο αναλύσεων";
const KEY_FORMAT = /^[A-Za-z0-9_-]{16,64}$/;

test.describe("wave 4 one-click time in a real browser", () => {
  test("AC-IDEM-6: +15′ on a step of Σήμερα sends an Idempotency-Key of 16 to 64 characters, the API answers 200 across the two origins and the row shows 'καταγράφηκαν 15′ σήμερα'", async ({
    page,
  }) => {
    await markReadySeen("maria");
    await signInThroughApi(page, "maria");
    await page.goto("/today");
    await expect(page.getByRole("heading", { name: /^Εκπρόθεσμα\s*\d+$/ })).toBeVisible();
    const row = page.locator(".td-row").filter({ has: page.getByRole("checkbox", { name: new RegExp(FINAL_DRAFT) }) });
    await expect(row).toHaveCount(1);

    const sent = page.waitForRequest((request) => request.method() === "POST" && /\/actions\/[^/]+\/quick-time$/.test(request.url()));
    await row.getByRole("button", { name: new RegExp(`^Καταγραφή 15 λεπτών: ${FINAL_DRAFT}`) }).click();
    const request = await sent;

    const key = await request.headerValue("idempotency-key");
    expect(key ?? "(no Idempotency-Key header)", "the request carries an Idempotency-Key of 16 to 64 characters").toMatch(KEY_FORMAT);
    const response = await request.response();
    expect(response?.status(), "the API answers 200: the preflight allowed the header").toBe(200);
    await expect(row).toContainText("καταγράφηκαν 15′ σήμερα");
  });
});
