// What a spec imports: `import { test, expect, signInAs, expectNoAxeViolations } from "../fixtures"`.
import { test as base, expect } from "@playwright/test";
import { FIXED_NOW } from "./env";

/** `test` with the business clock pinned in the browser (Date.now and new Date() read FIXED_NOW; timers keep running). */
export const test = base.extend<{ fixedClock: void }>({
  fixedClock: [
    async ({ page }, use) => {
      await page.clock.setFixedTime(FIXED_NOW);
      await use();
    },
    { auto: true },
  ],
});

export { expect };
export { signInAs } from "./auth";
export { expectNoAxeViolations, AXE_TAGS } from "./a11y";
export { API_URL, FIXED_NOW, SEED_PASSWORD, USERS, USER_ALIASES, WEB_URL, resolveUser } from "./env";
export type { E2eUser, UserKey } from "./env";
