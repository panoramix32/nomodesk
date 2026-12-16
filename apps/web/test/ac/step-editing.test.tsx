// Wave 2 acceptance, the steps of a matter: editing a chain, adding a standalone step, the numbering of chain steps,
// editing the matter itself and the business-date notice. Component level: the matter page is rendered by its route path
// inside the signed-in layout with the demo seed and the wave 2 writes served by MSW (a PUT of the steps changes the seed
// the way the API does, so the read view after saving shows what the API now holds).
import type { MatterPageResponse } from "@nomodesk/shared";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { server } from "../setup/server";
import { ACTIONS } from "../fixtures/demo-data";
import { API, ids, matterByCode, personName, todayResponse } from "../fixtures/demo-api";
import { installDemoApiW2 } from "../fixtures/demo-api-w2";
import { before, heading, literal, main, norm, within } from "../fixtures/dom";
import { renderRouteW2 } from "../fixtures/route-w2";
import { BROWSER_NOW, activeElement, announcements, dmy, editRowOf, readRowOf, readable, toastText, usePinnedBrowserClock } from "../fixtures/w2-dom";

vi.mock("next/navigation", async () => (await import("../fixtures/route")).navigationModule);

// Titles as the seed holds them at import: a saved chain removes steps from the live seed, and the test still names them.
const SEED_TITLES = new Map(ACTIONS.map((a) => [a.id, a.t]));
const title = (id: string): string => SEED_TITLES.get(id)!;
const due = (id: string): string => ACTIONS.find((a) => a.id === id)!.due;
const CHAIN_IDS = ["a31", "a32", "a33", "a8", "a9", "a10"];
const CHAIN_TITLES = CHAIN_IDS.map(title);
const others = (own: string, all: string[] = CHAIN_TITLES) => all.filter((t) => t !== own);

type PageTransform = (page: MatterPageResponse) => MatterPageResponse;

/** The chain of the page with the steps of `patches` (by title) changed. */
function withSteps(patches: Record<string, Partial<MatterPageResponse["chains"][number]["steps"][number]>>): PageTransform {
  return (page) => ({
    ...page,
    chains: page.chains.map((chain) => ({
      ...chain,
      steps: chain.steps.map((step) => (patches[step.title] ? { ...step, ...patches[step.title] } : step)),
    })),
  });
}
const OPEN = { status: "open", doneAt: null, doneBy: null } as const;

async function openMatter(code: string, pages: Record<string, PageTransform> = {}) {
  const api = installDemoApiW2({ pages });
  const matter = matterByCode(code);
  const rendered = await renderRouteW2(`/matters/${ids.matter(matter.id)}`);
  expect(rendered.found, "a page exists at /matters/<id>").toBe(true);
  await screen.findByRole("heading", { level: 1, name: matter.title });
  return { api, matter, rendered: rendered as Extract<typeof rendered, { found: true }> };
}

async function startEditing() {
  await userEvent.click(await screen.findByRole("button", { name: "Επεξεργασία" }));
  await screen.findByRole("button", { name: "Τέλος επεξεργασίας" });
}

const control = (role: "textbox" | "combobox" | "checkbox" | "button", prefix: string, step: string) =>
  within(main()).getByRole(role, { name: `${prefix}: ${step}` });
const fieldTitles = (): string[] =>
  within(main())
    .getAllByRole("textbox", { name: /^Κείμενο βήματος:/ })
    .map((field) => (field as HTMLInputElement).value);
const dateOf = (step: string): string => (control("textbox", "Ημερομηνία βήματος", step) as HTMLInputElement).value;

describe("editing the steps of a chain", () => {
  usePinnedBrowserClock();

  it("AC-STEP-1: pressing 'Επεξεργασία' on the chain of Φ-2026/033 makes the 3 open steps editable with controls labelled by the step text and leaves the 3 completed steps read-only", async () => {
    await openMatter("Φ-2026/033");
    await startEditing();

    for (const id of ["a8", "a9", "a10"]) {
      const text = title(id);
      const action = ACTIONS.find((a) => a.id === id)!;
      expect((control("textbox", "Κείμενο βήματος", text) as HTMLInputElement).value).toBe(text);
      expect(control("combobox", "Υπεύθυνος βήματος", text)).toHaveDisplayValue(personName(action.who));
      expect(dateOf(text)).toBe(dmy(action.due));
      expect(control("checkbox", "Προθεσμία", text)).not.toBeChecked();
    }
    expect(within(main()).getAllByRole("textbox", { name: /^Κείμενο βήματος:/ })).toHaveLength(3);
    for (const id of ["a31", "a32", "a33"]) {
      expect(within(main()).getByText(title(id)), "completed step stays as text").toBeInTheDocument();
      expect(within(main()).queryByRole("textbox", { name: new RegExp(`${literal(title(id)).source}$`) })).toBeNull();
    }
  });

  it("AC-STEP-2: 'Μετακίνηση κάτω' on step 4 exchanges steps 4 and 5 with their dates, keeps focus on that step's move control and announces its new position", async () => {
    await openMatter("Φ-2026/033");
    await startEditing();
    const [first, second] = [title("a8"), title("a9")];
    expect(fieldTitles().slice(0, 2)).toEqual([first, second]);

    await userEvent.click(control("button", "Μετακίνηση κάτω", first));

    await waitFor(() => expect(fieldTitles().slice(0, 2)).toEqual([second, first]));
    expect(dateOf(second)).toBe(dmy(due("a8")));
    expect(dateOf(first)).toBe(dmy(due("a9")));
    expect(activeElement()).toBe(control("button", "Μετακίνηση κάτω", first));
    expect(announcements()).toContain(first);
    expect(announcements()).toMatch(/\b5\b/);
  });

  it("AC-STEP-3: moving a step marked 'Προθεσμία' with 04/01/2027 up above an ordinary step dated 21/12/2026 makes it step 2 with its own date, and the other step keeps 21/12/2026", async () => {
    const deadline = title("a33");
    const ordinary = title("a32");
    await openMatter("Φ-2026/033", {
      "Φ-2026/033": withSteps({
        [ordinary]: { ...OPEN, dueOn: "2026-12-21", isDeadline: false },
        [deadline]: { ...OPEN, dueOn: "2027-01-04", isDeadline: true },
      }),
    });
    await startEditing();
    expect(fieldTitles().slice(0, 2)).toEqual([ordinary, deadline]);
    expect(dateOf(deadline)).toBe("04/01/2027");
    expect(dateOf(ordinary)).toBe("21/12/2026");

    await userEvent.click(control("button", "Μετακίνηση πάνω", deadline));

    await waitFor(() => expect(fieldTitles().slice(0, 2)).toEqual([deadline, ordinary]));
    expect(dateOf(deadline)).toBe("04/01/2027");
    expect(control("checkbox", "Προθεσμία", deadline)).toBeChecked();
    expect(dateOf(ordinary)).toBe("21/12/2026");
    expect(control("checkbox", "Προθεσμία", ordinary)).not.toBeChecked();
    const done = within(main()).getByText(title("a31"));
    expect(before(done, control("textbox", "Κείμενο βήματος", deadline)), "the deadline step is now the first open step, step 2").toBe(true);
  });

  it("AC-STEP-4: removing a step names it in a notice with focus on 'Αναίρεση', and undoing puts it back in its place with its values", async () => {
    await openMatter("Φ-2026/033");
    await startEditing();
    const removed = title("a9");
    const owner = personName(ACTIONS.find((a) => a.id === "a9")!.who);

    await userEvent.click(control("button", "Αφαίρεση", removed));

    const notice = await screen.findByText(literal(`Αφαιρέθηκε «${removed}»`));
    expect(notice).toBeInTheDocument();
    expect(within(main()).queryByRole("textbox", { name: `Κείμενο βήματος: ${removed}` })).toBeNull();
    const undo = screen.getByRole("button", { name: "Αναίρεση" });
    expect(activeElement()).toBe(undo);

    await userEvent.click(undo);

    await waitFor(() => expect(fieldTitles()).toEqual([title("a8"), removed, title("a10")]));
    expect(dateOf(removed)).toBe(dmy(due("a9")));
    expect(control("combobox", "Υπεύθυνος βήματος", removed)).toHaveDisplayValue(owner);
    expect(screen.queryByText(literal(`Αφαιρέθηκε «${removed}»`))).toBeNull();
  });

  it("AC-STEP-5: typing 'Αντίγραφο Ε9' in 'Νέο βήμα' and pressing 'Προσθήκη' appends a step owned by MT and dated Friday 25/12/2026 when the last step is Friday 18/12/2026", async () => {
    const last = title("a10");
    await openMatter("Φ-2026/033", { "Φ-2026/033": withSteps({ [last]: { dueOn: "2026-12-18" } }) });
    await startEditing();

    await userEvent.type(within(main()).getByRole("textbox", { name: "Νέο βήμα" }), "Αντίγραφο Ε9");
    await userEvent.click(within(main()).getByRole("button", { name: "Προσθήκη" }));

    await waitFor(() => expect(fieldTitles().at(-1)).toBe("Αντίγραφο Ε9"));
    expect(fieldTitles()).toHaveLength(4);
    const row = editRowOf("Αντίγραφο Ε9");
    expect(within(row).getByRole("combobox", { name: /^Υπεύθυνος βήματος:/ })).toHaveDisplayValue(personName("MT"));
    expect((within(row).getByRole("textbox", { name: /^Ημερομηνία βήματος:/ }) as HTMLInputElement).value).toBe("25/12/2026");
  });

  it("AC-STEP-8: a date typed as 32/13/2026 shows 'Ημερομηνία σε μορφή ηη/μμ/εεεε, π.χ. 21/12/2026' and the field goes back to its previous value", async () => {
    await openMatter("Φ-2026/033");
    await startEditing();
    const step = title("a9");
    const field = control("textbox", "Ημερομηνία βήματος", step);

    await userEvent.clear(field);
    await userEvent.type(field, "32/13/2026");
    await userEvent.tab();

    expect(await screen.findByText("Ημερομηνία σε μορφή ηη/μμ/εεεε, π.χ. 21/12/2026")).toBeInTheDocument();
    await waitFor(() => expect(dateOf(step)).toBe(dmy(due("a9"))));
  });
});

describe("saving the steps of a chain", () => {
  usePinnedBrowserClock();
  const added = "Έλεγχος εγγράφων από τον πελάτη";

  it("AC-STEP-9: 'Τέλος επεξεργασίας' after a move, a removal and an addition sends one PUT with all open steps, shows the new order numbered 4 to 6, toasts 'Τα βήματα αποθηκεύτηκαν' and focuses 'Επεξεργασία'", async () => {
    const { api, matter } = await openMatter("Φ-2026/033");
    await startEditing();
    await userEvent.click(control("button", "Μετακίνηση κάτω", title("a8")));
    await userEvent.click(control("button", "Αφαίρεση", title("a10")));
    await userEvent.type(within(main()).getByRole("textbox", { name: "Νέο βήμα" }), added);
    await userEvent.click(within(main()).getByRole("button", { name: "Προσθήκη" }));
    await waitFor(() => expect(fieldTitles()).toEqual([title("a9"), title("a8"), added]));

    await userEvent.click(screen.getByRole("button", { name: "Τέλος επεξεργασίας" }));

    const path = `/matters/${ids.matter(matter.id)}/chains/${ids.chain(matter.id, "Αποδοχή κληρονομιάς")}/steps`;
    await waitFor(() => expect(api.count("PUT", path)).toBe(1));
    const body = api.bodies("PUT", path)[0] as { version: number; steps: { id?: string; title: string; ownerPersonId: string }[] };
    expect(body.version).toBe(1);
    expect(body.steps.map((s) => s.id)).toEqual([ids.action("a9"), ids.action("a8"), undefined]);
    expect(body.steps.map((s) => s.title)).toEqual([title("a9"), title("a8"), added]);
    expect(body.steps[2]?.ownerPersonId).toBe(ids.person("MT"));

    await waitFor(() => expect(toastText()).toContain("Τα βήματα αποθηκεύτηκαν"));
    const order = [title("a9"), title("a8"), added];
    await waitFor(() => expect(within(main()).getByText(added)).toBeInTheDocument());
    const all = [...CHAIN_TITLES.slice(0, 3), ...order];
    all.forEach((text, index) => {
      expect(readable(readRowOf(text, others(text, all))), `step ${index + 1}`).toContain(`βήμα ${index + 1} από 6`);
    });
    expect(before(within(main()).getByText(title("a9")), within(main()).getByText(title("a8")))).toBe(true);
    expect(before(within(main()).getByText(title("a8")), within(main()).getByText(added))).toBe(true);
    expect(within(main()).queryByText(title("a10"))).toBeNull();
    await waitFor(() => expect(screen.getByRole("button", { name: "Επεξεργασία" })).toHaveFocus());
  });

  it("AC-STEP-9: when the API answers 409 the page says 'Τα βήματα άλλαξαν από άλλον χρήστη' and shows the steps as the other user saved them", async () => {
    const { api } = await openMatter("Φ-2026/033");
    await startEditing();
    await userEvent.click(control("button", "Μετακίνηση κάτω", title("a8")));
    const renamed = "Ενημέρωση πελάτη (αναθεωρημένο από συνάδελφο)";
    api.concurrentEdit("Φ-2026/033", renamed);

    await userEvent.click(screen.getByRole("button", { name: "Τέλος επεξεργασίας" }));

    expect(await screen.findByText(/Τα βήματα άλλαξαν από άλλον χρήστη/)).toBeInTheDocument();
    await waitFor(() => {
      const shown = within(main()).queryByText(renamed) ?? within(main()).queryByDisplayValue(renamed);
      expect(shown, "the reloaded steps carry the other user's text").not.toBeNull();
    });
    expect(api.count("PUT", /\/steps$/)).toBe(1);
  });
});

describe("a standalone step and the numbering of chain steps", () => {
  usePinnedBrowserClock();

  it("AC-ACT-3: adding 'Ενημέρωση πελάτη' for NP due 18/12/2026 under 'Προσθήκη βήματος' lists it under 'Μεμονωμένα βήματα' and on NP's Σήμερα in the next four days", async () => {
    const { api, matter, rendered } = await openMatter("Φ-2026/062");
    await userEvent.click(within(main()).getByRole("button", { name: "Προσθήκη βήματος" }));
    await userEvent.type(await screen.findByRole("textbox", { name: /^Τίτλος βήματος/ }), "Ενημέρωση πελάτη");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: /^Υπεύθυνος/ }), personName("NP"));
    await userEvent.type(screen.getByRole("textbox", { name: /^Ημερομηνία/ }), "18/12/2026");
    await userEvent.click(screen.getByRole("button", { name: "Προσθήκη" }));

    await waitFor(() => expect(api.count("POST", `/matters/${ids.matter(matter.id)}/actions`)).toBe(1));
    expect(api.bodies("POST", `/matters/${ids.matter(matter.id)}/actions`)[0]).toMatchObject({
      title: "Ενημέρωση πελάτη",
      ownerPersonId: ids.person("NP"),
      dueOn: "2026-12-18",
    });
    const section = (await screen.findByRole("heading", { name: "Μεμονωμένα βήματα" })).closest("section") as HTMLElement;
    await waitFor(() => expect(within(section).getByText("Ενημέρωση πελάτη")).toBeInTheDocument());

    rendered.unmount();
    api.setUser("NP");
    const today = await renderRouteW2("/today");
    expect(today.found, "a page exists at /today").toBe(true);
    const upcoming = await screen.findByRole("heading", { name: /^Επόμενες 4 ημέρες\s*\d+$/ });
    const row = within(main())
      .getAllByRole("checkbox")
      .find((box) => (box.getAttribute("aria-label") ?? "").endsWith("Ενημέρωση πελάτη") || norm(box.closest("li")?.textContent).includes("Ενημέρωση πελάτη"));
    expect(row, "NP's Σήμερα lists the new step").toBeDefined();
    expect(before(upcoming, row as HTMLElement)).toBe(true);
  });

  it("AC-MATTER-8: the 6 steps of 'Αποδοχή κληρονομιάς' on Φ-2026/033 expose 'βήμα N από 6' in list order, open steps still show the number alone, and a standalone step exposes none", async () => {
    const standalone = "Αποστολή πρόσκλησης στον πελάτη";
    await openMatter("Φ-2026/033", {
      "Φ-2026/033": (page) => ({
        ...page,
        standaloneSteps: [
          {
            ...page.chains[0]!.steps[3]!,
            id: ids.action("a34"),
            chainId: null,
            position: null,
            title: standalone,
            dueSource: "manual",
          },
        ],
      }),
    });

    const rows = CHAIN_TITLES.map((text) => within(main()).getByText(text).closest("li") as HTMLElement);
    rows.forEach((row, index) => {
      expect(row, `row of step ${index + 1}`).not.toBeNull();
      expect(readable(row), `step ${index + 1}`).toContain(`βήμα ${index + 1} από 6`);
      if (index >= 3) expect(within(row).getByText(String(index + 1), { exact: true }), `visible marker of step ${index + 1}`).toBeInTheDocument();
      if (index > 0) expect(before(rows[index - 1]!, row)).toBe(true);
    });
    const row = within(main()).getByText(standalone).closest("li") as HTMLElement;
    expect(readable(row)).not.toMatch(/βήμα/);
    expect(row.getAttribute("aria-label") ?? "").not.toMatch(/βήμα/);
  });
});

describe("editing the matter itself", () => {
  usePinnedBrowserClock();

  it("AC-MATTER-6: 'Επεξεργασία στοιχείων' on Φ-2026/062 changes the title, sets the counterparty and adds Δημήτρης Αλεξίου, and the header, the counterparty and the people list show them after saving", async () => {
    const { api, matter } = await openMatter("Φ-2026/062");
    expect(norm(main().textContent)).not.toContain("Δημήτρης Αλεξίου");

    await userEvent.click(within(main()).getByRole("button", { name: "Επεξεργασία στοιχείων" }));
    const dialog = await screen.findByRole("dialog");
    const titleField = within(dialog).getByRole("textbox", { name: /^Αντικείμενο/ });
    await userEvent.clear(titleField);
    await userEvent.type(titleField, "Διόρθωση κτηματολογικής εγγραφής — αγροτεμάχιο Λαγκαδά (αναθεωρημένη)");
    await userEvent.type(within(dialog).getByRole("textbox", { name: /^Αντισυμβαλλόμενος/ }), "Κτηματική Λαγκαδά Ε.Π.Ε.");
    await userEvent.click(within(dialog).getByRole("checkbox", { name: /^Δημήτρης Αλεξίου/ }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Αποθήκευση" }));

    await waitFor(() => expect(api.count("PATCH", `/matters/${ids.matter(matter.id)}`)).toBe(1));
    const body = api.bodies("PATCH", `/matters/${ids.matter(matter.id)}`)[0] as { peopleIds: string[] };
    expect(body).toMatchObject({
      title: "Διόρθωση κτηματολογικής εγγραφής — αγροτεμάχιο Λαγκαδά (αναθεωρημένη)",
      counterparty: "Κτηματική Λαγκαδά Ε.Π.Ε.",
    });
    expect(body.peopleIds).toContain(ids.person("x2"));
    await screen.findByRole("heading", { level: 1, name: /\(αναθεωρημένη\)$/ });
    expect(norm(main().textContent)).toContain("Κτηματική Λαγκαδά Ε.Π.Ε.");
    expect(norm(main().textContent)).toContain("Δημήτρης Αλεξίου");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("the business date of a matter page", () => {
  beforeEachFakeClock();

  it("AC-UX-5: three seconds after the steps are shown with no answer to the business-date request they show plain dates and a notice with a retry button, and the retry brings 'σήμερα' back once the API answers", async () => {
    let answering = false;
    const api = installDemoApiW2();
    server.use(
      http.get(`${API}/today`, () => (answering ? HttpResponse.json(todayResponse(api.state, "office", "MT")) : new Promise<never>(() => undefined))),
      http.get(`${API}/business-date`, () => (answering ? HttpResponse.json({ businessDate: todayResponse(api.state, "office", "MT").date }) : new Promise<never>(() => undefined))),
    );
    const matter = matterByCode("Φ-2026/033");
    const rendered = await renderRouteW2(`/matters/${ids.matter(matter.id)}`);
    expect(rendered.found, "a page exists at /matters/<id>").toBe(true);
    const pump = async (ms: number, check: () => boolean = () => false, slice = 20): Promise<boolean> => {
      for (let spent = 0; spent < ms; spent += slice) {
        await new Promise<void>((resolve) => (globalThis as unknown as { setImmediate: (run: () => void) => void }).setImmediate(resolve));
        await vi.advanceTimersByTimeAsync(slice);
        if (check()) return true;
      }
      return check();
    };
    const shown = await pump(1000, () => screen.queryByRole("heading", { level: 1, name: matter.title }) !== null && screen.queryByText(title("a8")) !== null);
    expect(shown, "the matter page shows its data while the business-date request is pending").toBe(true);
    const notice = () => screen.queryByText(/Η σημερινή ημερομηνία δεν φορτώθηκε/);

    await pump(2500);
    expect(notice(), "no notice before 3 seconds").toBeNull();
    await pump(1000, () => notice() !== null);
    expect(notice(), "the notice after 3 seconds").not.toBeNull();

    const steps = ["a8", "a9", "a10"].map(title);
    for (const text of steps) {
      const row = readable(readRowOf(text, others(text, CHAIN_TITLES)));
      expect(row, text).not.toMatch(/εκπρόθεσμο|σήμερα|αύριο/);
    }
    expect(readable(readRowOf(title("a8"), others(title("a8"))))).toContain("14/12/2026");

    answering = true;
    const retry = within((notice() as HTMLElement).parentElement as HTMLElement).getByRole("button", { name: /^Δοκιμ(ή|άστε) ξανά$/ });
    retry.click();
    const back = await pump(2000, () => notice() === null && /σήμερα/.test(readable(readRowOf(title("a8"), others(title("a8"))))));
    expect(back, "after the retry the notice is gone and the step due that day reads σήμερα").toBe(true);
    expect(heading(matter.title)).toBeInTheDocument();
  });
});

/** Fake timers for the whole of a describe (timers and Date), pinned to the browser time far from the business date. */
function beforeEachFakeClock(): void {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    vi.setSystemTime(new Date(BROWSER_NOW));
  });
  afterEach(() => {
    vi.useRealTimers();
  });
}
