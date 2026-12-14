import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { AXE_TAGS } from "../a11y";

/** The WCAG 2.2 AA violations on the current page, one line each (rule, impact, offending selectors). */
export async function axeViolations(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  return violations.map(
    (violation) =>
      `${violation.id} (${violation.impact ?? "n/a"}): ${violation.nodes.map((node) => node.target.join(" ")).join(" | ")}`,
  );
}
