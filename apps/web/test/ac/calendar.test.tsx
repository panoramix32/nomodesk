// Wave 3 acceptance, Ημερολόγιο (month and week) and the one-click time of its agenda. Component level: /calendar is rendered
// by its route path inside the signed-in layout, with the demo seed on the reference day 14/12/2026 and GET /calendar,
// GET /business-date and the step writes served by MSW (fixtures/demo-api-w3-office.ts). The browser clock is pinned to 2031:
// "today" and everything that is due or overdue come from the API. The criteria name results, not widgets, so the tests find
// controls by the words of the criteria and by the vocabulary below; a builder who needs another word asks for the test to
// be changed, not the other way.
//
// Vocabulary the screen must offer (S-WEB-13, S-WEB-14, prototype vCalendar):
//   heading level 1: the month and year in the nominative, "Δεκέμβριος 2026", "Ιανουάριος 2027"
//   view toggle, buttons: "Μήνας", "Εβδομάδα"; month navigation, buttons: "Προηγούμενος μήνας", "Επόμενος μήνας", "Σήμερα"
//   month grid: one `grid` (or `table`) whose column headers read "Δε", "Τρ", "Τε", "Πε", "Πα", "Σα", "Κυ"; one `button` per day,
//     weeks complete from Monday to Sunday; the accessible name of a day button starts with the long date as `formatDateLong`
//     writes it ("Δευτέρα 14 Δεκεμβρίου 2026") and goes on with the number of its open steps and, when one of them is a deadline, a
//     word that starts with "προθεσμ" (for example "Τρίτη 16 Δεκεμβρίου 2026: 3 βήματα, 1 προθεσμία")
//   roving tabindex: the selected day's button has tabindex 0, every other day button -1; the day of the business date has
//     aria-current="date"; the arrow keys, Home and End move the selection and the focus together
//   agenda of the selected day: a level 2 heading holding the long date inside an `aria-live` region; one `StepRow` per open step
//     (checkbox "Ολοκληρώθηκε: <title>", buttons "Καταγραφή 15 λεπτών: <title>" and "Καταγραφή 30 λεπτών: <title>", and after
//     +30′ the row text "καταγράφηκαν 30′ σήμερα"); the entries of the day listed after a heading "Καταγράφηκαν"
//   week view: after "Εβδομάδα", one list item or table row per day from the business date for 7 days, whose text starts with
//     the weekday and the date as dd/mm ("Δευ 14/12"), holding the open steps of that day; a deadline step carries the word
//     "Προθεσμία" and its matter code
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { formatDateLong } from "@nomodesk/shared";
import { describe, expect, it, vi } from "vitest";
import { ACTIONS, EVENTS, MATTERS, TODAY } from "../fixtures/demo-data";
import { ids } from "../fixtures/demo-api";
import { installOfficeApi } from "../fixtures/demo-api-w3-office";
import { literal, main, norm, within } from "../fixtures/dom";
import { renderRouteW3Office } from "../fixtures/route-w3-office";
import { readRowOf, rowOfStep, usePinnedBrowserClock } from "../fixtures/w2-dom";

vi.mock("next/navigation", async () => (await import("../fixtures/route")).navigationModule);

const prefix = (text: string, length = 30): string => text.slice(0, length);
const openSteps = () => ACTIONS.filter((a) => !a.done && MATTERS.find((m) => m.id === a.m)?.status === "active");
const stepsOn = (iso: string) => openSteps().filter((a) => a.due === iso);

async function openCalendar(api = installOfficeApi(), url = "/calendar") {
  const rendered = await renderRouteW3Office(url);
  expect(rendered.found, "a page exists at /calendar").toBe(true);
  await screen.findByRole("heading", { level: 1, name: "Δεκέμβριος 2026" });
  return { api, rendered: rendered as Extract<Awaited<ReturnType<typeof renderRouteW3Office>>, { found: true }> };
}

function grid(): HTMLElement {
  const found =
    screen.queryAllByRole("grid")[0] ?? screen.queryAllByRole("table").find((table) => within(table).queryAllByRole("button").length >= 28);
  expect(found, "the month grid (a grid or table with one button per day)").toBeDefined();
  return found as HTMLElement;
}

/** A day button and its accessible name, by the long date the name starts with. */
function dayButton(iso: string): { element: HTMLElement; name: string; rest: string } {
  const long = formatDateLong(iso);
  let name = "";
  const element = within(grid()).getByRole("button", {
    name: (accessible) => {
      if (accessible.startsWith(long)) name = accessible;
      return accessible.startsWith(long);
    },
  });
  return { element, name, rest: name.slice(long.length) };
}

const dayButtons = (): HTMLElement[] => within(grid()).getAllByRole("button");
const focusable = (): HTMLElement[] => dayButtons().filter((button) => button.getAttribute("tabindex") === "0");

/** The agenda heading that names the selected day, and whether it sits in an aria-live region. */
function agendaHeading(iso: string): HTMLElement {
  const long = formatDateLong(iso);
  const found = screen.getAllByRole("heading").find((h) => norm(h.textContent).includes(long));
  expect(found, `an agenda heading naming ${long}`).toBeDefined();
  return found as HTMLElement;
}

function expectSelected(iso: string): void {
  const selected = focusable();
  expect(selected, "exactly one day button has tabindex 0").toHaveLength(1);
  expect(selected[0]).toBe(dayButton(iso).element);
  const heading = agendaHeading(iso);
  expect(heading.closest("[aria-live]"), "the agenda heading is inside an aria-live region").not.toBeNull();
}

const stepCheckboxes = (): HTMLElement[] => within(main()).queryAllByRole("checkbox");

describe("Ημερολόγιο, month", () => {
  usePinnedBrowserClock();

  it("AC-CAL-1: December 2026 is shown as Monday-first weeks with 14/12 selected and marked as today, each day with open steps counts them and names deadlines, and the agenda of 14/12 lists its 6 steps and the 2 entries of that day", async () => {
    await openCalendar();
    await waitFor(() => expect(stepCheckboxes()).toHaveLength(6));

    const headers = within(grid()).getAllByRole("columnheader").map((header) => norm(header.textContent));
    expect(headers).toEqual(["Δε", "Τρ", "Τε", "Πε", "Πα", "Σα", "Κυ"]);
    const first = dayButtons()[0] as HTMLElement;
    const last = dayButtons().at(-1) as HTMLElement;
    expect(first, "the grid starts on Monday 30/11").toBe(dayButton("2026-11-30").element);
    expect(last, "the grid ends on Sunday 03/01").toBe(dayButton("2027-01-03").element);
    expect(dayButtons()).toHaveLength(35);

    const today = dayButton(TODAY);
    expect(today.element).toHaveAttribute("aria-current", "date");
    expect(dayButtons().filter((button) => button.getAttribute("aria-current") === "date")).toHaveLength(1);
    expectSelected(TODAY);

    // Every day of the grid: the count of its open steps, and a word for deadlines only where there is one.
    for (let day = 0; day < 35; day += 1) {
      const date = new Date(Date.UTC(2026, 10, 30 + day)).toISOString().slice(0, 10);
      const steps = stepsOn(date);
      const { rest } = dayButton(date);
      if (steps.length > 0) expect(rest, `the count of steps on ${date}`).toMatch(new RegExp(`(^|[^0-9])${steps.length}([^0-9]|$)`));
      if (steps.some((a) => a.deadline)) expect(rest, `deadline named on ${date}`).toMatch(/προθεσμ/i);
      else expect(rest, `no deadline named on ${date}`).not.toMatch(/προθεσμ/i);
    }
    expect(dayButton("2026-12-16").rest).toMatch(/(^|[^0-9])3([^0-9]|$)/);

    // The agenda of 14/12: its 6 steps (as step rows) and the 2 entries logged that day, and nothing of other days.
    for (const action of stepsOn(TODAY)) expect(within(main()).getByRole("checkbox", { name: literal(prefix(action.t, 20)) })).toBeInTheDocument();
    const text = norm(main().textContent);
    const loggedToday = EVENTS.filter((e) => e.d === TODAY);
    expect(loggedToday).toHaveLength(2);
    for (const event of loggedToday) expect(text).toContain(prefix(event.note));
    const earlier = EVENTS.find((e) => e.id === "e5") as (typeof EVENTS)[number];
    expect(earlier.d).toBe("2026-12-11");
    expect(text, "an entry of another day is not in the agenda").not.toContain(prefix(earlier.note));
    expect(within(main()).getByRole("heading", { name: "Καταγράφηκαν" })).toBeInTheDocument();
  });

  it("AC-CAL-2: from 14/12 the keys ArrowRight, ArrowDown, Home and End select 15/12, 22/12, 21/12 and 27/12, exactly one day button has tabindex 0 each time, and the agenda heading names the selected day", async () => {
    await openCalendar();
    await waitFor(() => expect(stepCheckboxes()).toHaveLength(6));
    dayButton(TODAY).element.focus();
    expect(dayButton(TODAY).element).toHaveFocus();
    expectSelected(TODAY);

    for (const [key, expected] of [
      ["{ArrowRight}", "2026-12-15"],
      ["{ArrowDown}", "2026-12-22"],
      ["{Home}", "2026-12-21"],
      ["{End}", "2026-12-27"],
    ] as const) {
      await userEvent.keyboard(key);
      await waitFor(() => expect(focusable()).toHaveLength(1));
      expectSelected(expected);
      expect(dayButton(expected).element, `focus follows the selection after ${key}`).toHaveFocus();
    }
  });

  it("AC-CAL-3: 'Επόμενος μήνας' shows January 2027 with the step due 12/01/2027 marked, and 'Σήμερα' from there shows December 2026 with 14/12 selected", async () => {
    const cases = [
      { name: "next month from December", presses: ["Επόμενος μήνας"], month: "Ιανουάριος 2027" },
      { name: "today from January", presses: ["Επόμενος μήνας", "Σήμερα"], month: "Δεκέμβριος 2026" },
    ];
    const api = installOfficeApi();
    for (const row of cases) {
      cleanup();
      await openCalendar(api);
      for (const label of row.presses) await userEvent.click(within(main()).getByRole("button", { name: label }));
      await screen.findByRole("heading", { level: 1, name: row.month });
      if (row.month === "Ιανουάριος 2027") {
        const marked = await waitFor(() => {
          const day = dayButton("2027-01-12");
          expect(day.rest, `${row.name}: the step due 12/01/2027 is counted`).toMatch(/(^|[^0-9])1([^0-9]|$)/);
          return day;
        });
        expect(marked.rest).not.toMatch(/προθεσμ/i);
      } else {
        await waitFor(() => expect(stepCheckboxes()).toHaveLength(6));
        expectSelected(TODAY);
        expect(dayButton(TODAY).element, `${row.name}: 14/12 is today`).toHaveAttribute("aria-current", "date");
      }
    }
  });
});

describe("Ημερολόγιο, week", () => {
  usePinnedBrowserClock();

  it("AC-CAL-4: 'Εβδομάδα' shows 7 rows, one per day from 14/12 to 20/12, each listing that day's open steps, with 'Προθεσμία' on the 16/12 step of Φ-2026/049", async () => {
    await openCalendar();
    await userEvent.click(within(main()).getByRole("button", { name: "Εβδομάδα" }));

    const days = ["14", "15", "16", "17", "18", "19", "20"];
    const rows = await waitFor(() => {
      const found = Array.from(main().querySelectorAll<HTMLElement>('li, tr, [role="row"]')).filter((element) =>
        /^[^\d]{0,20}\d{2}\/12(?!\d)/.test(norm(element.textContent)),
      );
      expect(found.map((element) => /(\d{2})\/12/.exec(norm(element.textContent))?.[1]), "one row per day, in order").toEqual(days);
      return found;
    });

    days.forEach((day, index) => {
      const row = rows[index] as HTMLElement;
      const text = norm(row.textContent);
      for (const action of stepsOn(`2026-12-${day}`)) expect(text, `row ${day}/12 lists ${prefix(action.t)}`).toContain(action.t);
      for (const other of openSteps().filter((a) => a.due !== `2026-12-${day}` && a.due >= "2026-12-14" && a.due <= "2026-12-20")) {
        expect(text, `row ${day}/12 holds no step of another day`).not.toContain(other.t);
      }
    });
    expect(norm(main().textContent), "a step due after the week is not listed").not.toContain((stepsOn("2026-12-21")[0] as { t: string }).t);

    const sixteenth = stepsOn("2026-12-16");
    expect(sixteenth).toHaveLength(3);
    const deadlineStep = sixteenth.find((a) => a.deadline) as (typeof sixteenth)[number];
    expect(MATTERS.find((m) => m.id === deadlineStep.m)?.code).toBe("Φ-2026/049");
    const others = sixteenth.filter((a) => a !== deadlineStep).map((a) => a.t);
    const line = readRowOf(deadlineStep.t, others, rows[2] as HTMLElement);
    expect(norm(line.textContent)).toContain("Προθεσμία");
    expect(norm(line.textContent)).toContain("Φ-2026/049");
    for (const title of others) expect(norm(readRowOf(title, [deadlineStep.t, ...others.filter((t) => t !== title)], rows[2] as HTMLElement).textContent)).not.toContain("Προθεσμία");
  });
});

describe("Ημερολόγιο, one-click time in the agenda", () => {
  usePinnedBrowserClock();

  it("AC-CAL-5: +30′ on a step of the 15/12 agenda shows 'καταγράφηκαν 30′ σήμερα' on its row and logs 30 minutes on that step's matter dated today", async () => {
    const { api } = await openCalendar();
    await userEvent.click(dayButton("2026-12-15").element);
    await waitFor(() => expect(stepCheckboxes()).toHaveLength(3));
    expectSelected("2026-12-15");

    const target = stepsOn("2026-12-15").find((a) => a.id === "a24") as (typeof ACTIONS)[number];
    const title = target.t;
    const button = within(main()).getByRole("button", { name: (name) => name.startsWith("Καταγραφή 30 λεπτών") && name.includes(title) });
    await userEvent.click(button);

    await waitFor(() => {
      const row = rowOfStep(within(main()).getByRole("checkbox", { name: literal(prefix(title, 20)) }));
      expect(norm(row.textContent)).toContain("καταγράφηκαν 30′ σήμερα");
    });
    expect(api.writes()).toContain(`POST /actions/${ids.action("a24")}/quick-time`);
    expect(api.quickLogged()).toEqual([{ matterCode: "Φ-2026/045", occurredOn: TODAY, minutes: 30 }]);
  });
});
