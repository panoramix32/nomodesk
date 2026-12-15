// Builder tests of the chain editor on the matter page: what stays on screen when a save fails, the stale-chain choices,
// the guard against leaving with unsaved changes, and the cases where no request is sent.
import type { MatterPageResponse } from "@nomodesk/shared";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { API, ids, matterByCode, problem } from "../../../../test/fixtures/demo-api";
import { ACTIONS } from "../../../../test/fixtures/demo-data";
import { installDemoApiW2 } from "../../../../test/fixtures/demo-api-w2";
import { main, within } from "../../../../test/fixtures/dom";
import { nav, renderRouteW2 } from "../../../../test/fixtures/route-w2";
import { activeElement, toastText } from "../../../../test/fixtures/w2-dom";
import { server } from "../../../../test/setup/server";

vi.mock("next/navigation", async () => (await import("../../../../test/fixtures/route")).navigationModule);

const title = (id: string): string => ACTIONS.find((a) => a.id === id)!.t;
// Φ-2026/033: three completed steps and three open ones (a8, a9, a10).
const FIRST = title("a8");
const SECOND = title("a9");
const LAST = title("a10");

type PageTransform = (page: MatterPageResponse) => MatterPageResponse;

async function openMatter(code = "Φ-2026/033", pages: Record<string, PageTransform> = {}) {
  const api = installDemoApiW2({ pages });
  const matter = matterByCode(code);
  const rendered = await renderRouteW2(`/matters/${ids.matter(matter.id)}`);
  expect(rendered.found).toBe(true);
  await screen.findByRole("heading", { level: 1, name: matter.title });
  return api;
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
const SAVE_FAILED = /^Οι αλλαγές στα βήματα δεν αποθηκεύτηκαν\./;
const finish = () => screen.getByRole("button", { name: "Τέλος επεξεργασίας" });

describe("saving the steps of a chain", () => {
  it("sends no request when nothing changed and leaves edit mode", async () => {
    const api = await openMatter();
    await startEditing();
    await userEvent.click(finish());
    await waitFor(() => expect(screen.queryByRole("button", { name: "Τέλος επεξεργασίας" })).toBeNull());
    expect(api.count("PUT", /\/steps$/)).toBe(0);
  });

  it("blocks the save when a step has no text and names the step", async () => {
    const api = await openMatter();
    await startEditing();
    await userEvent.clear(control("textbox", "Κείμενο βήματος", SECOND));
    await userEvent.click(finish());
    expect(await screen.findByText("Γράψτε το κείμενο του βήματος.")).toBeInTheDocument();
    expect(api.count("PUT", /\/steps$/)).toBe(0);
    expect(screen.getByRole("button", { name: "Τέλος επεξεργασίας" })).toBeInTheDocument();
  });

  it("disables moving the first step up and the last step down, and gives completed steps no controls", async () => {
    await openMatter();
    await startEditing();
    expect(control("button", "Μετακίνηση πάνω", FIRST)).toBeDisabled();
    expect(control("button", "Μετακίνηση κάτω", LAST)).toBeDisabled();
    expect(control("button", "Μετακίνηση κάτω", FIRST)).toBeEnabled();
    for (const id of ["a31", "a32", "a33"]) {
      expect(within(main()).queryByRole("button", { name: new RegExp(`: ${title(id)}$`) })).toBeNull();
    }
  });

  it("keeps focus on the control of the moved step", async () => {
    await openMatter();
    await startEditing();
    await userEvent.click(control("button", "Μετακίνηση κάτω", FIRST));
    expect(fieldTitles()).toEqual([SECOND, FIRST, LAST]);
    expect(activeElement()).toBe(control("button", "Μετακίνηση κάτω", FIRST));
  });

  it("removes a step with an undo that puts it back where it was", async () => {
    await openMatter();
    await startEditing();
    await userEvent.click(control("button", "Αφαίρεση", SECOND));
    expect(fieldTitles()).toEqual([FIRST, LAST]);
    await userEvent.click(screen.getByRole("button", { name: "Αναίρεση" }));
    expect(fieldTitles()).toEqual([FIRST, SECOND, LAST]);
  });
});

describe("a save that fails", () => {
  it("stays on screen with the draft until it is retried, and then saves once more", async () => {
    const api = await openMatter();
    let refuse = true;
    server.use(
      http.put(`${API}/matters/:matterId/chains/:chainId/steps`, async ({ request }) => {
        const body = await request.json();
        api.recorded.push({ method: "PUT", path: "/matters/x/chains/x/steps", body });
        return refuse ? problem(500, "internal") : HttpResponse.json({}, { status: 500 });
      }),
    );
    await startEditing();
    await userEvent.click(control("button", "Μετακίνηση κάτω", FIRST));
    await userEvent.click(finish());

    const alert = await screen.findByText(SAVE_FAILED);
    expect(alert).toBeInTheDocument();
    expect(fieldTitles()).toEqual([SECOND, FIRST, LAST]);
    // Still there after the user keeps editing.
    await userEvent.type(control("textbox", "Κείμενο βήματος", LAST), "!");
    expect(screen.getByText(SAVE_FAILED)).toBeInTheDocument();
    refuse = false;
    await userEvent.click(within(alert.closest("[role='alert']") as HTMLElement).getByRole("button", { name: "Δοκιμή ξανά" }));
    await waitFor(() => expect(api.count("PUT", /\/steps$/)).toBe(2));
  });

  it("is dismissed only by the user and leaves the draft", async () => {
    await openMatter();
    server.use(http.put(`${API}/matters/:matterId/chains/:chainId/steps`, () => problem(500, "internal")));
    await startEditing();
    await userEvent.click(control("button", "Μετακίνηση κάτω", FIRST));
    await userEvent.click(finish());
    const alert = (await screen.findByText(SAVE_FAILED)).closest("[role='alert']") as HTMLElement;
    await userEvent.click(within(alert).getByRole("button", { name: "Κλείσιμο" }));
    expect(screen.queryByText(SAVE_FAILED)).toBeNull();
    expect(fieldTitles()).toEqual([SECOND, FIRST, LAST]);
  });
});

describe("a chain that somebody else changed", () => {
  async function staleEditor() {
    const api = await openMatter();
    await startEditing();
    await userEvent.click(control("button", "Μετακίνηση κάτω", FIRST));
    const renamed = "Ενημέρωση πελάτη (αναθεωρημένο από συνάδελφο)";
    api.concurrentEdit("Φ-2026/033", renamed);
    await userEvent.click(finish());
    await screen.findByText("Τα βήματα άλλαξαν από άλλον χρήστη.");
    return { api, renamed };
  }

  it("keeps the draft next to the steps as the other user saved them", async () => {
    const { renamed } = await staleEditor();
    expect(screen.getByText("Οι αλλαγές σας")).toBeInTheDocument();
    expect(fieldTitles()).toEqual([SECOND, FIRST, LAST]);
    await waitFor(() => expect(within(main()).getAllByText(renamed).length).toBeGreaterThan(0));
  });

  it("replaces the draft with the other user's steps when asked", async () => {
    const { renamed } = await staleEditor();
    await userEvent.click(screen.getByRole("button", { name: "Απόρριψη των αλλαγών μου" }));
    await waitFor(() => expect(screen.queryByText("Τα βήματα άλλαξαν από άλλον χρήστη.")).toBeNull());
    await waitFor(() => expect(fieldTitles()).toContain(renamed));
    expect(fieldTitles()).not.toEqual([SECOND, FIRST, LAST]);
  });

  it("saves the own list on top of the new version only after a named confirmation", async () => {
    const { api } = await staleEditor();
    await userEvent.click(screen.getByRole("button", { name: "Αποθήκευση της λίστας μου όπως είναι" }));
    const dialog = await screen.findByRole("dialog");
    expect(api.count("PUT", /\/steps$/)).toBe(1);
    await userEvent.click(within(dialog).getByRole("button", { name: "Αφαίρεση και αντικατάσταση" }));
    await waitFor(() => expect(api.count("PUT", /\/steps$/)).toBe(2));
    const [first, second] = api.bodies("PUT", /\/steps$/) as { version: number }[];
    expect(second.version).toBeGreaterThan(first.version);
    await waitFor(() => expect(toastText()).toContain("Τα βήματα αποθηκεύτηκαν"));
  });
});

describe("leaving with unsaved changes", () => {
  it("asks first, stays on request and leaves only when told to", async () => {
    await openMatter();
    await startEditing();
    await userEvent.click(control("button", "Μετακίνηση κάτω", FIRST));
    const before = nav.history.length;
    const link = within(main()).getAllByRole("link")[0] as HTMLElement;
    await userEvent.click(link);
    const dialog = await screen.findByRole("dialog", { name: "Μη αποθηκευμένες αλλαγές" });
    expect(nav.history.length).toBe(before);
    await userEvent.click(within(dialog).getByRole("button", { name: "Παραμονή" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(nav.history.length).toBe(before);
    expect(fieldTitles()).toEqual([SECOND, FIRST, LAST]);

    await userEvent.click(link);
    const again = await screen.findByRole("dialog", { name: "Μη αποθηκευμένες αλλαγές" });
    await userEvent.click(within(again).getByRole("button", { name: "Έξοδος χωρίς αποθήκευση" }));
    await waitFor(() => expect(nav.history.length).toBe(before + 1));
  });

  it("does not ask when the draft equals the saved steps", async () => {
    await openMatter();
    await startEditing();
    await userEvent.click(within(main()).getAllByRole("link")[0] as HTMLElement);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("an archived matter", () => {
  it("offers no editing of steps and no new step", async () => {
    await openMatter("Φ-2026/033", {
      "Φ-2026/033": (page) => ({ ...page, matter: { ...page.matter, status: "archived", closedOn: "2026-06-30" } }),
    });
    expect(screen.queryByRole("button", { name: "Επεξεργασία" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Προσθήκη βήματος" })).toBeNull();
    expect(screen.getByRole("button", { name: "Επαναφορά από το αρχείο" })).toBeInTheDocument();
  });
});
