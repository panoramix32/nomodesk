// Wave 4 acceptance, the business date of the matter page and of Νέος φάκελος read from GET /business-date. Component level:
// both screens are rendered by their route path inside the signed-in layout with the demo seed served by MSW. The tests read
// what the screens show and which routes they asked: the page never asks GET /today for its date.
import { instantiateTemplate } from "@nomodesk/shared";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { server } from "../setup/server";
import { ACTIONS } from "../fixtures/demo-data";
import { API, ids, matterByCode, problem } from "../fixtures/demo-api";
import { installDemoApiW2, templatesResponse } from "../fixtures/demo-api-w2";
import { main, norm, within } from "../fixtures/dom";
import { renderRouteW2 } from "../fixtures/route-w2";
import { BROWSER_NOW, readRowOf, readable, usePinnedBrowserClock } from "../fixtures/w2-dom";

vi.mock("next/navigation", async () => (await import("../fixtures/route")).navigationModule);

const SEED_TITLES = new Map(ACTIONS.map((a) => [a.id, a.t]));
const title = (id: string): string => SEED_TITLES.get(id)!;
const CHAIN_TITLES = ["a31", "a32", "a33", "a8", "a9", "a10"].map(title);
const others = (own: string): string[] => CHAIN_TITLES.filter((t) => t !== own);
const UNAVAILABLE = /Η σημερινή ημερομηνία δεν φορτώθηκε/;

const requested = (api: { requests: string[] }, route: string): number => api.requests.filter((request) => request === `GET ${route}`).length;

describe("the business date of the matter page", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    vi.setSystemTime(new Date(BROWSER_NOW));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("AC-UX-7: three seconds after the data is shown with no answer from GET /business-date the steps show plain dates and a notice with a retry button, the retry brings 'σήμερα' back once the date is answered, and the page never asks GET /today", async () => {
    let answering = false;
    const api = installDemoApiW2();
    server.use(
      http.get(`${API}/business-date`, () => (answering ? HttpResponse.json({ businessDate: "2026-12-14" }) : new Promise<never>(() => undefined))),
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
    expect(shown, "the matter page shows its data while GET /business-date is pending").toBe(true);
    const notice = () => screen.queryByText(UNAVAILABLE);
    const stepRow = (id: string) => readable(readRowOf(title(id), others(title(id))));

    await pump(2500);
    expect(notice(), "no notice before 3 seconds").toBeNull();
    await pump(1000, () => notice() !== null);
    expect(notice(), "the notice after 3 seconds").not.toBeNull();

    for (const id of ["a8", "a9", "a10"]) {
      expect(stepRow(id), title(id)).not.toMatch(/εκπρόθεσμο|σήμερα|αύριο/);
    }
    expect(stepRow("a8")).toContain("14/12/2026");

    answering = true;
    const retry = within((notice() as HTMLElement).parentElement as HTMLElement).getByRole("button", { name: /^Δοκιμ(ή|άστε) ξανά$/ });
    retry.click();
    const back = await pump(2000, () => notice() === null && /σήμερα/.test(stepRow("a8")));
    expect(back, "after the retry the notice is gone and the step due that day reads σήμερα").toBe(true);
    expect(requested(api, "/business-date"), "the date was asked from GET /business-date").toBeGreaterThanOrEqual(2);
    expect(requested(api, "/today"), "the page made 0 requests to /today").toBe(0);
  });
});

describe("the business date of Νέος φάκελος", () => {
  usePinnedBrowserClock();

  it("AC-NEWM-12: with GET /today answering 500, 'Κληρονομικό' and 'Αποδοχή κληρονομιάς' show the preview with 6 steps dated from the business date 14/12/2026, no notice about the date, 1 request to /business-date and 0 to /today", async () => {
    const api = installDemoApiW2();
    server.use(http.get(`${API}/today`, () => problem(500, "internal")));
    const rendered = await renderRouteW2("/matters/new");
    expect(rendered.found, "a page exists at /matters/new").toBe(true);
    await screen.findByRole("navigation", { name: "Κύρια πλοήγηση" });
    const group = await screen.findByRole("radiogroup", { name: /^Νομική κατηγορία/ });
    await userEvent.click(within(group).getByRole("radio", { name: /^Κληρονομικό/ }));
    const templates = await screen.findByRole("radiogroup", { name: /Πρότυπο διαδικασίας/ });
    await userEvent.click(within(templates).getByRole("radio", { name: /^Αποδοχή κληρονομιάς/ }));

    const template = templatesResponse().templates.find((t) => t.id === ids.template("t1"))!;
    const lead = ids.person("MT");
    const expected = instantiateTemplate(template, { openedOn: "2026-12-14", leadPersonId: lead, anchorDates: {} });
    expect(expected).toHaveLength(6);
    const titles = template.steps.map((s) => s.title);
    const area = () => screen.getByRole("complementary", { name: "Θα ανοίξει ως" });
    await waitFor(() => {
      for (const step of expected) {
        const text = readable(readRowOf(step.title, titles.filter((t) => t !== step.title), area()));
        if (step.dueOn) {
          const [, month, day] = step.dueOn.split("-");
          expect(text, `the date of "${step.title}" computed from 14/12/2026`).toContain(`${day}/${month}`);
        } else {
          expect(text, `"${step.title}" has no date`).toContain("χωρίς ημερομηνία");
        }
      }
    });
    expect(norm(main().textContent), "no notice about an unavailable date").not.toMatch(UNAVAILABLE);
    expect(requested(api, "/business-date"), "the page made 1 request to /business-date").toBe(1);
    expect(requested(api, "/today"), "the page made 0 requests to /today").toBe(0);
  });
});
