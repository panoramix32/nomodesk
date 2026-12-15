// Builder tests of the month grid cell: what is visible in a day button must be contained in its accessible name, and the
// overflow count is drawn from an attribute so it is not a text the name lacks.
import type { CalendarDay } from "@nomodesk/shared";
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "../../../test/setup/render";
import { buildMonth } from "./model";
import { MonthGrid } from "./MonthGrid";

function stepsOf(count: number, date: string): CalendarDay {
  const steps = Array.from({ length: count }, (_, index) => ({ id: `s${index}`, isDeadline: index === 0 })) as unknown as CalendarDay["steps"];
  return { date, steps, events: [] };
}

function renderGrid(stepCount: number) {
  const days = new Map<string, CalendarDay>([["2026-12-14", stepsOf(stepCount, "2026-12-14")]]);
  renderWithProviders(
    <MonthGrid
      model={buildMonth("2026-12-14")}
      selected="2026-12-14"
      businessDate="2026-12-14"
      days={days}
      busy={false}
      onSelect={() => {}}
      onMove={() => {}}
    />,
  );
  return screen.getByRole("grid").querySelector<HTMLElement>('button[data-date="2026-12-14"]') as HTMLElement;
}

describe("month grid day button", () => {
  it("holds nothing but the day number as visible text, even when more steps than dots exist", () => {
    const button = renderGrid(7);
    expect(button.textContent).toBe("14");
    expect(button.getAttribute("aria-label")).toContain("14");
  });

  it("carries the overflow count as an attribute on the dots, only when there are more steps than dots", () => {
    const button = renderGrid(7);
    expect(button.querySelector(".cal-dots")?.getAttribute("data-more")).toBe("+2");
  });

  it("has no overflow attribute for a day within the dot limit", () => {
    const button = renderGrid(3);
    expect(button.querySelector(".cal-dots")?.hasAttribute("data-more")).toBe(false);
    expect(button.querySelectorAll(".cal-dots i")).toHaveLength(3);
  });
});
