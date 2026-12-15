// Builder tests of the matter actions: edit the details, archive and reopen, and the named dates of the sidebar.
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { API, ids, matterByCode, matterPageResponse, problem } from "../../../../test/fixtures/demo-api";
import { installDemoApiW2 } from "../../../../test/fixtures/demo-api-w2";
import { main, within } from "../../../../test/fixtures/dom";
import { renderRouteW2 } from "../../../../test/fixtures/route-w2";
import { toastText } from "../../../../test/fixtures/w2-dom";
import { makeQueryClient } from "@/lib/query-client";
import { server } from "../../../../test/setup/server";

vi.mock("next/navigation", async () => (await import("../../../../test/fixtures/route")).navigationModule);

const CODE = "Φ-2026/033";

async function openMatter(options: { user?: string; archived?: boolean } = {}) {
  const api = installDemoApiW2({
    pages: options.archived
      ? { [CODE]: (page) => ({ ...page, matter: { ...page.matter, status: "archived", closedOn: "2026-06-30" } }) }
      : {},
  });
  if (options.user) api.setUser(options.user);
  const matter = matterByCode(CODE);
  const rendered = await renderRouteW2(`/matters/${ids.matter(matter.id)}`);
  expect(rendered.found).toBe(true);
  await screen.findByRole("heading", { level: 1, name: matter.title });
  return { api, matter };
}

const RATE = /^Ωριαία χρέωση φακέλου/;

describe("editing the details of a matter", () => {
  it("shows the rate field to an administrator only", async () => {
    await openMatter();
    await userEvent.click(screen.getByRole("button", { name: "Επεξεργασία στοιχείων" }));
    const dialog = await screen.findByRole("dialog", { name: "Επεξεργασία στοιχείων" });
    expect(within(dialog).getByRole("textbox", { name: RATE })).toBeInTheDocument();
  });

  it("hides the rate field from everybody else", async () => {
    await openMatter({ user: "NP" });
    await userEvent.click(await screen.findByRole("button", { name: "Επεξεργασία στοιχείων" }));
    const dialog = await screen.findByRole("dialog", { name: "Επεξεργασία στοιχείων" });
    expect(within(dialog).queryByRole("textbox", { name: RATE })).toBeNull();
  });

  it("sends nothing when nothing changed, and only the changed field otherwise", async () => {
    const { api, matter } = await openMatter();
    await userEvent.click(screen.getByRole("button", { name: "Επεξεργασία στοιχείων" }));
    let dialog = await screen.findByRole("dialog", { name: "Επεξεργασία στοιχείων" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Αποθήκευση" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.count("PATCH", `/matters/${ids.matter(matter.id)}`)).toBe(0);

    await userEvent.click(screen.getByRole("button", { name: "Επεξεργασία στοιχείων" }));
    dialog = await screen.findByRole("dialog", { name: "Επεξεργασία στοιχείων" });
    await userEvent.type(within(dialog).getByRole("textbox", { name: /^Αντισυμβαλλόμενος/ }), "Ε.Π.Ε. Δοκιμή");
    await userEvent.click(within(dialog).getByRole("button", { name: "Αποθήκευση" }));
    await waitFor(() => expect(api.count("PATCH", `/matters/${ids.matter(matter.id)}`)).toBe(1));
    expect(api.bodies("PATCH", `/matters/${ids.matter(matter.id)}`)[0]).toEqual({ counterparty: "Ε.Π.Ε. Δοκιμή" });
    await waitFor(() => expect(toastText()).toContain("Τα στοιχεία του φακέλου αποθηκεύτηκαν"));
  });

  it("refuses an empty subject without a request", async () => {
    const { api, matter } = await openMatter();
    await userEvent.click(screen.getByRole("button", { name: "Επεξεργασία στοιχείων" }));
    const dialog = await screen.findByRole("dialog", { name: "Επεξεργασία στοιχείων" });
    await userEvent.clear(within(dialog).getByRole("textbox", { name: /^Αντικείμενο/ }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Αποθήκευση" }));
    expect(await within(dialog).findAllByText(/./, { selector: ".field-error" })).not.toHaveLength(0);
    expect(api.count("PATCH", `/matters/${ids.matter(matter.id)}`)).toBe(0);
  });
});

describe("the people of a matter that a colleague changed while the dialog was open", () => {
  it("keeps the colleague addition when the user adds somebody else", async () => {
    const live = { on: false };
    const colleague = ids.person("KM");
    const api = installDemoApiW2({
      pages: {
        [CODE]: (page) => (live.on ? { ...page, people: [...page.people, { ...page.people[0]!, id: colleague }] } : page),
      },
    });
    const matter = matterByCode(CODE);
    const client = makeQueryClient();
    await renderRouteW2(`/matters/${ids.matter(matter.id)}`, { client });
    await screen.findByRole("heading", { level: 1, name: matter.title });
    await userEvent.click(screen.getByRole("button", { name: "Επεξεργασία στοιχείων" }));
    const dialog = await screen.findByRole("dialog", { name: "Επεξεργασία στοιχείων" });
    const checkedBefore = within(dialog).getAllByRole("checkbox").filter((box) => (box as HTMLInputElement).checked).length;
    const reads = api.pageReads(ids.matter(matter.id));
    live.on = true;
    await client.invalidateQueries({ queryKey: ["matter", ids.matter(matter.id)] });
    await waitFor(() => expect(api.pageReads(ids.matter(matter.id))).toBeGreaterThan(reads));
    const unchecked = within(dialog)
      .getAllByRole("checkbox")
      .filter((box) => !(box as HTMLInputElement).checked)
      .at(-1);
    expect(unchecked).toBeDefined();
    await userEvent.click(unchecked!);
    await userEvent.click(within(dialog).getByRole("button", { name: "Αποθήκευση" }));
    await waitFor(() => expect(api.count("PATCH", `/matters/${ids.matter(matter.id)}`)).toBe(1));
    const body = api.bodies("PATCH", `/matters/${ids.matter(matter.id)}`)[0] as { peopleIds: string[] };
    expect(body.peopleIds).toContain(colleague);
    expect(body.peopleIds).toHaveLength(checkedBefore + 2);
  });
});

describe("archiving and reopening", () => {
  it("keeps a refusal in the dialog until it is dismissed", async () => {
    await openMatter();
    server.use(http.post(`${API}/matters/:matterId/archive`, () => problem(409, "matter.has-open-steps")));
    await userEvent.click(screen.getByRole("button", { name: "Αρχειοθέτηση" }));
    const dialog = await screen.findByRole("dialog", { name: "Αρχειοθέτηση φακέλου" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Αρχειοθέτηση" }));
    const alert = (await within(dialog).findByText(/^Ο φάκελος δεν αρχειοθετήθηκε\./)).closest("[role='alert']") as HTMLElement;
    expect(alert).toBeInTheDocument();
    await userEvent.click(within(alert).getByRole("button", { name: "Κλείσιμο" }));
    expect(within(dialog).queryByText(/^Ο φάκελος δεν αρχειοθετήθηκε\./)).toBeNull();
  });

  it("archives with one request and says so", async () => {
    const { matter } = await openMatter();
    let calls = 0;
    server.use(
      http.post(`${API}/matters/:matterId/archive`, () => {
        calls += 1;
        return HttpResponse.json({ ...matterPageResponse(matter.id), matter: { ...matterPageResponse(matter.id).matter, status: "archived", closedOn: "2026-12-14" } });
      }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Αρχειοθέτηση" }));
    const dialog = await screen.findByRole("dialog", { name: "Αρχειοθέτηση φακέλου" });
    await userEvent.dblClick(within(dialog).getByRole("button", { name: "Αρχειοθέτηση" }));
    await waitFor(() => expect(toastText()).toContain("Ο φάκελος αρχειοθετήθηκε"));
    expect(calls).toBe(1);
  });

  it("offers reopening on an archived matter, keeps a failure visible and reopens on retry", async () => {
    const { matter } = await openMatter({ archived: true });
    expect(screen.queryByRole("button", { name: "Επεξεργασία στοιχείων" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Αρχειοθέτηση" })).toBeNull();
    let refuse = true;
    let calls = 0;
    server.use(
      http.post(`${API}/matters/:matterId/reopen`, () => {
        calls += 1;
        return refuse ? problem(500, "internal") : HttpResponse.json(matterPageResponse(matter.id));
      }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Επαναφορά από το αρχείο" }));
    const alert = (await screen.findByText(/^Ο φάκελος δεν επανήλθε από το αρχείο\./)).closest("[role='alert']") as HTMLElement;
    refuse = false;
    await userEvent.click(within(alert).getByRole("button", { name: "Δοκιμή ξανά" }));
    await waitFor(() => expect(toastText()).toContain("Ο φάκελος επανήλθε από το αρχείο"));
    expect(calls).toBe(2);
  });
});

describe("the notice after a named date changed", () => {
  it("lists the steps the server moved and stays until dismissed", async () => {
    const api = installDemoApiW2();
    const opened = api.openMatter({
      clientId: ids.client("c2"),
      categoryId: ids.category("klir"),
      templateId: ids.template("t1"),
      title: "Αποδοχή κληρονομιάς — αγρός Λαγκαδά",
      leadPersonId: ids.person("MT"),
    });
    await renderRouteW2(`/matters/${opened.matterId}`);
    await screen.findByRole("heading", { level: 1, name: /Αποδοχή κληρονομιάς — αγρός Λαγκαδά/ });
    const field = await screen.findByRole("textbox", { name: /^Ημερομηνία θανάτου/ });
    await userEvent.type(field, "14/07/2026");
    await userEvent.click(screen.getByRole("button", { name: "Αποθήκευση" }));

    const notice = await screen.findByText(/^Ο διακομιστής υπολόγισε ξανά τις ημερομηνίες των βημάτων:/);
    const region = notice.closest("[role='status']") as HTMLElement;
    expect(within(region).getByText(/χωρίς ημερομηνία → 14\/01\/2027/)).toBeInTheDocument();
    expect(within(main()).getAllByText(/14\/01\/2027/).length).toBeGreaterThan(0);
    expect(api.count("PUT", /\/anchor-dates$/)).toBe(1);
    expect(screen.getByText(/^Ο διακομιστής υπολόγισε ξανά/)).toBeInTheDocument();
    await userEvent.click(within(region).getByRole("button", { name: "Κλείσιμο" }));
    expect(screen.queryByText(/^Ο διακομιστής υπολόγισε ξανά/)).toBeNull();
  });
});
