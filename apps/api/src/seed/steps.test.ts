import { describe, expect, it } from "vitest";
import { loadSteps } from "./index.js";
import { RESET_TABLES } from "./reset.js";

describe("seed steps", () => {
  it("run in file-name order and each default-exports a function", async () => {
    const steps = await loadSteps();
    expect(steps.map((s) => s.name)).toEqual([
      "01-practice-and-people.ts",
      "02-taxonomy.ts",
      "03-clients-and-matters.ts",
      "04-chains-and-steps.ts",
      "05-timeline.ts",
      "06-finance.ts",
      "60-attachments.ts",
    ]);
    for (const step of steps) expect(typeof step.run).toBe("function");
  });
});

describe("reset tables", () => {
  it("never include the audit log or the practice", () => {
    expect(RESET_TABLES).not.toContain("audit_log");
    expect(RESET_TABLES).not.toContain("practices");
  });

  it("empty children before their parents", () => {
    const order = (table: (typeof RESET_TABLES)[number]) => RESET_TABLES.indexOf(table);
    expect(order("payments")).toBeLessThan(order("invoices"));
    expect(order("invoices")).toBeLessThan(order("clients"));
    expect(order("events")).toBeLessThan(order("matters"));
    expect(order("actions")).toBeLessThan(order("matters"));
    expect(order("chains")).toBeLessThan(order("matters"));
    expect(order("matters")).toBeLessThan(order("clients"));
    expect(order("template_steps")).toBeLessThan(order("templates"));
    expect(order("templates")).toBeLessThan(order("categories"));
    expect(order("people")).toBeLessThan(order("auth_user"));
  });
});
