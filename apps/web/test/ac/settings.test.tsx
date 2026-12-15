// Wave 3 acceptance, Ευρετήριο: categories, templates, users and fees, external associates, the access log, and what a
// colleague who is not an administrator sees. Component level: the four sections are rendered by their route path inside
// `app/(app)/settings/layout` inside the signed-in layout, with the demo seed and the administration routes served by MSW
// (fixtures/demo-api-w3-admin.ts). The criteria name results, not widgets, so the tests find controls by the words of the
// criteria and by the vocabulary below; a builder who needs another word asks for the test to be changed, not the other way.
//
// Vocabulary the screens must offer (the accessible name starts with it unless a RegExp says otherwise):
//   sub-navigation, links: "Κατηγορίες", "Πρότυπα", "Χρήστες και αμοιβές", "Καταγραφή πρόσβασης" (the last for administrators only)
//   categories: button "Νέα κατηγορία"; fields "Όνομα" and "Ομάδα"; per row buttons "Μετονομασία" and "Αρχειοθέτηση"; "Αποθήκευση"
//   templates: button "Νέο πρότυπο"; fields "Όνομα" and "Κατηγορία"; button "Προσθήκη βήματος"; per step "Τίτλος βήματος",
//     "Μετά από" (number), "Μονάδα" (options "ημέρες" and "μήνες"), "Υπεύθυνος" (option "Υπεύθυνος φακέλου"), checkbox "Προθεσμία"
//   users: per row button "Επεξεργασία" and field "Αμοιβή"; button "Προσθήκη εξωτερικού συνεργάτη"; fields "Ονοματεπώνυμο" and
//     "Ρόλος" or "Ιδιότητα"; heading "Εξωτερικοί συνεργάτες (χωρίς σύνδεση)"
//   access log: a table (one `row` per entry, header row first); a field "Πελάτης" (select or combobox) filters it
//   a form or dialog that holds a field also holds its submit button
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ids } from "../fixtures/demo-api";
import { installAdminApi, type AdminApi } from "../fixtures/demo-api-w3-admin";
import { CATEGORIES } from "../fixtures/demo-data";
import { before, errorTextOf, literal, main, norm, smallestElementWith, within } from "../fixtures/dom";
import { nav, renderRouteW3 } from "../fixtures/route-w3-admin";
import { GREEK_LETTERS, readRowOf, readable, usePinnedBrowserClock } from "../fixtures/w2-dom";
import { makeTestQueryClient } from "../setup/render";

vi.mock("next/navigation", async () => (await import("../fixtures/route")).navigationModule);

type Mounted = Extract<Awaited<ReturnType<typeof renderRouteW3>>, { found: true }>;

async function mount(url: string, client = makeTestQueryClient()): Promise<Mounted> {
  const rendered = await renderRouteW3(url, { client });
  expect(rendered.found, `a page exists at ${url}`).toBe(true);
  await screen.findByRole("navigation", { name: "Κύρια πλοήγηση" });
  return rendered as Mounted;
}

/** What a colleague without administration rights must not be offered: any control that adds, changes, reviews or invites. */
const ADMIN_WORDS =
  /^(Νέο|Νέα|Νέος|Προσθήκη|Προσθέστε|Επεξεργασία|Μετονομασία|Αρχειοθέτηση|Πρόσκληση|Επαναποστολή|Αποθήκευση|Σήμανση|Αλλαγή)(\s|:|$)|ελεγμέν/;

function adminControls(root: HTMLElement): string[] {
  const named = within(root)
    .queryAllByRole("button")
    .map((button) => norm(button.getAttribute("aria-label") ?? button.textContent))
    .filter((name) => ADMIN_WORDS.test(name));
  const fields = within(root).queryAllByRole("textbox").map((field) => `field: ${field.getAttribute("aria-label") ?? field.id}`);
  const numbers = within(root).queryAllByRole("spinbutton").map((field) => `field: ${field.getAttribute("aria-label") ?? field.id}`);
  return [...named, ...fields, ...numbers];
}

/** Sets a field the way a person does: a select takes the option whose text matches, any other field is cleared and typed into. */
async function fill(field: HTMLElement, value: string | RegExp): Promise<void> {
  if (field instanceof HTMLSelectElement) {
    const option = Array.from(field.options).find((o) => (typeof value === "string" ? norm(o.textContent).startsWith(value) : value.test(norm(o.textContent))));
    expect(option, `an option for ${String(value)}`).toBeDefined();
    await userEvent.selectOptions(field, option as HTMLOptionElement);
    return;
  }
  if (field.getAttribute("type") === "checkbox") {
    if (!(field as HTMLInputElement).checked) await userEvent.click(field);
    return;
  }
  await userEvent.clear(field);
  await userEvent.type(field, String(value));
}

/** The submit button of the form or dialog that holds `field`. */
async function submitFrom(field: HTMLElement, name: RegExp = /^(Αποθήκευση|Προσθήκη(?! βήματος)|Δημιουργία)/): Promise<void> {
  const container = field.closest<HTMLElement>('[role="dialog"], form');
  expect(container, "the field sits in a form or a dialog").not.toBeNull();
  await userEvent.click(within(container as HTMLElement).getByRole("button", { name }));
}

const findField = (label: RegExp) => screen.findByLabelText(label);
const getField = (label: RegExp) => screen.getByLabelText(label);

async function openAddForm(button: RegExp, firstField: RegExp): Promise<HTMLElement> {
  const open = screen.queryByLabelText(firstField);
  if (open) return open;
  await userEvent.click(within(main()).getByRole("button", { name: button }));
  return findField(firstField);
}

/** Elements of the main region whose own text starts with (or, in "holds" mode, contains) `text`, outside forms, dialogs and option lists. */
function labelsWith(text: string, mode: "starts" | "holds" = "starts"): HTMLElement[] {
  const own = (element: Element): string =>
    norm(Array.from(element.childNodes).filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.textContent).join(" "));
  return Array.from(main().querySelectorAll<HTMLElement>("*")).filter(
    (element) =>
      (mode === "starts" ? own(element).replace(/^§\s*/, "").startsWith(text) : own(element).includes(text)) &&
      !element.closest("form, [role='dialog'], select, option, datalist"),
  );
}

const rowOf = (text: string): HTMLElement => {
  const row = within(main()).getAllByRole("row").find((candidate) => norm(candidate.textContent).includes(text));
  expect(row, `a table row for ${text}`).toBeDefined();
  return row as HTMLElement;
};

describe("Ευρετήριο › Κατηγορίες", () => {
  usePinnedBrowserClock();
  afterEach(() => vi.restoreAllMocks());

  it("AC-ADMIN-14: MT adds 'Ναυτικό' to 'Εμπορικό' and Νέος φάκελος offers it, a second 'Ενοχικό' keeps the form open with a Greek error on the name field, every row offers rename and archive, and NP sees the 13 categories with no add, rename or archive control", async () => {
    const api = installAdminApi();
    const client = makeTestQueryClient();
    const settings = await mount("/settings/categories", client);
    await within(main()).findAllByText(literal("Ενοχικό"));
    expect(within(main()).getAllByRole("button", { name: /Μετονομ/ }), "a rename control per category").toHaveLength(CATEGORIES.length);
    expect(within(main()).getAllByRole("button", { name: /Αρχειοθ/ }), "an archive control per category").toHaveLength(CATEGORIES.length);

    const name = await openAddForm(/^Νέα κατηγορία/, /^Όνομα/);
    await fill(name, "Ναυτικό");
    await fill(getField(/^Ομάδα/), "Εμπορικό");
    await submitFrom(name);
    await waitFor(() => expect(api.count("POST", "/categories")).toBe(1));
    expect(api.bodies("POST", "/categories")[0]).toMatchObject({ name: "Ναυτικό", groupName: "Εμπορικό" });
    await waitFor(() => expect(labelsWith("Ναυτικό", "holds")).not.toHaveLength(0));
    const [commercial] = labelsWith("Εμπορικό");
    const [labour] = labelsWith("Εργατικό & κοινωνική ασφάλιση");
    const [added] = labelsWith("Ναυτικό", "holds");
    expect(commercial && labour && added, "the group labels and the new row are on the page").toBeTruthy();
    expect(before(commercial as Element, added as Element), "listed after its group label").toBe(true);
    expect(before(added as Element, labour as Element), "listed before the next group").toBe(true);

    const again = await openAddForm(/^Νέα κατηγορία/, /^Όνομα/);
    await fill(again, "Ενοχικό");
    await fill(getField(/^Ομάδα/), "Αστικό");
    await submitFrom(again);
    await waitFor(() => expect(api.count("POST", "/categories")).toBe(2));
    const nameAfter = await screen.findByLabelText(/^Όνομα/);
    await waitFor(() => expect(nameAfter).toHaveAttribute("aria-invalid", "true"));
    expect(errorTextOf(nameAfter)).toMatch(GREEK_LETTERS);
    expect(nameAfter).toHaveValue("Ενοχικό");
    expect(nameAfter.closest('[role="dialog"], form'), "the form is still open").not.toBeNull();

    settings.unmount();
    const newMatter = await mount(`/matters/new?clientId=${ids.client("c2")}`, client);
    const group = await screen.findByRole("radiogroup", { name: /^Νομική κατηγορία/ });
    expect(within(group).getAllByRole("radio")).toHaveLength(CATEGORIES.length + 1);
    expect(within(group).getByRole("radio", { name: /^Ναυτικό/ })).toBeInTheDocument();
    newMatter.unmount();

    const colleague = installAdminApi({ user: "NP" });
    await mount("/settings/categories");
    for (const category of CATEGORIES) await within(main()).findAllByText(literal(category.name));
    await waitFor(() => expect(colleague.answered("GET /me")).toBe(true));
    expect(adminControls(main())).toEqual([]);
  });
});

describe("Ευρετήριο › Πρότυπα", () => {
  usePinnedBrowserClock();

  it("AC-ADMIN-3: MT adds the template 'Σύσταση Ι.Κ.Ε.' to 'Εταιρικό' with two steps and its card shows both with timing, owner and deadline mark, Νέος φάκελος offers it under Εταιρικό with '2 πρότυπα', and no matter changes", async () => {
    const api = installAdminApi();
    const client = makeTestQueryClient();
    const first = "Κατάρτιση καταστατικού";
    const second = "Υποβολή στο ΓΕΜΗ";
    const settings = await mount("/settings/templates", client);
    await within(main()).findAllByText(literal("Αποδοχή κληρονομιάς"));

    const name = await openAddForm(/^Νέο πρότυπο/, /^Όνομα/);
    await fill(name, "Σύσταση Ι.Κ.Ε.");
    await fill(getField(/^Κατηγορία/), "Εταιρικό");
    const add = within((name.closest('[role="dialog"], form') ?? main()) as HTMLElement).getByRole("button", { name: /^Προσθήκη βήματος/ });
    while (screen.queryAllByLabelText(/^Τίτλος βήματος/).length < 2) await userEvent.click(add);
    expect(screen.getAllByLabelText(/^Τίτλος βήματος/), "two steps").toHaveLength(2);
    const titles = screen.getAllByLabelText(/^Τίτλος βήματος/);
    await fill(titles[0] as HTMLElement, first);
    await fill(titles[1] as HTMLElement, second);
    const offsets = screen.getAllByLabelText(/^Μετά από/);
    await fill(offsets[0] as HTMLElement, "5");
    await fill(offsets[1] as HTMLElement, "1");
    const units = screen.getAllByLabelText(/^Μονάδα/);
    await fill(units[0] as HTMLElement, /^ημέρ/i);
    await fill(units[1] as HTMLElement, /^μήν/i);
    await fill(screen.getAllByLabelText(/^Υπεύθυνος/)[0] as HTMLElement, /Υπεύθυνος φακέλου/i);
    await fill(screen.getAllByLabelText(/^Προθεσμία/)[1] as HTMLElement, "");
    await submitFrom(name);

    await waitFor(() => expect(api.count("POST", "/templates")).toBe(1));
    expect(api.bodies("POST", "/templates")[0]).toMatchObject({
      categoryId: ids.category("etair"),
      name: "Σύσταση Ι.Κ.Ε.",
      steps: [
        { title: first, offsetValue: 5, offsetUnit: "days", ownerMode: "lead", isDeadline: false },
        { title: second, offsetValue: 1, offsetUnit: "months", isDeadline: true },
      ],
    });
    expect(api.recorded.map((r) => `${r.method} ${r.path}`), "nothing but the template is written, so no matter changes").toEqual(["POST /templates"]);

    await waitFor(() => expect(smallestElementWith(main(), ["Σύσταση Ι.Κ.Ε.", first, second])).not.toBeNull());
    const card = smallestElementWith(main(), ["Σύσταση Ι.Κ.Ε.", first, second]) as HTMLElement;
    const stepOne = readable(readRowOf(first, [second], card));
    const stepTwo = readable(readRowOf(second, [first], card));
    expect(stepOne, "timing of step 1").toMatch(/5\s*ημέρ/);
    expect(stepOne, "owner of step 1").toMatch(/υπεύθυν\S* φακέλου/i);
    expect(stepOne, "no deadline mark on step 1").not.toMatch(/Προθεσμία/);
    expect(stepTwo, "timing of step 2").toMatch(/1\s*μήν/);
    expect(stepTwo, "deadline mark on step 2").toMatch(/Προθεσμία/);

    settings.unmount();
    await mount(`/matters/new?clientId=${ids.client("c2")}`, client);
    const categories = await screen.findByRole("radiogroup", { name: /^Νομική κατηγορία/ });
    expect(smallestElementWith(categories, ["Εταιρικό", "2 πρότυπα"], ["Κληρονομικό"]), "Εταιρικό now counts 2 templates").not.toBeNull();
    await userEvent.click(within(categories).getByRole("radio", { name: /^Εταιρικό/ }));
    const offered = await screen.findByRole("radiogroup", { name: /Πρότυπο διαδικασίας/ });
    expect(within(offered).getByRole("radio", { name: (name) => name.startsWith("Σύσταση Ι.Κ.Ε.") })).toBeInTheDocument();
  });
});

describe("Ευρετήριο › Χρήστες και αμοιβές", () => {
  usePinnedBrowserClock();

  it("AC-ADMIN-7: MT changes the rate of NP from 110 € to 125 € and the table shows 125 € for him and 110 € for the others, the API got 12 500 cents", async () => {
    const api = installAdminApi();
    await mount("/settings/users");
    await within(main()).findAllByText(literal("Νίκος Παπαδάκης"));
    expect(norm(rowOf("Νίκος Παπαδάκης").textContent)).toMatch(/110(,00)?\s*€/);

    await userEvent.click(within(rowOf("Νίκος Παπαδάκης")).getByRole("button", { name: /^(Επεξεργασία|Αλλαγή)/ }));
    const rate = await findField(/^Αμοιβή/);
    await fill(rate, "125");
    await submitFrom(rate);

    await waitFor(() => expect(api.count("PATCH", /^\/users\/[0-9a-f-]+$/)).toBe(1));
    expect(api.bodies("PATCH", /^\/users\/[0-9a-f-]+$/)[0]).toMatchObject({ defaultRateCents: 12_500 });
    await waitFor(() => expect(norm(rowOf("Νίκος Παπαδάκης").textContent)).toMatch(/125(,00)?\s*€/));
    expect(norm(rowOf("Νίκος Παπαδάκης").textContent)).not.toMatch(/110(,00)?\s*€/);
    expect(norm(rowOf("Ελένη Σαββίδου").textContent), "the other fees stay").toMatch(/110(,00)?\s*€/);
  });

  it("AC-ADMIN-10: MT adds the external associate 'Μαρίνα Κώστα, Συμβολαιογράφος Καλαμαριάς', she is listed under 'Εξωτερικοί συνεργάτες (χωρίς σύνδεση)', the matter's people offer her, and no user is created", async () => {
    const api = installAdminApi();
    const client = makeTestQueryClient();
    const matterUrl = `/matters/${ids.matter("m6")}`;
    const openEdit = async () => {
      await screen.findByRole("heading", { level: 1, name: /^Διόρθωση αρχικής/ });
      await userEvent.click(await within(main()).findByRole("button", { name: "Επεξεργασία στοιχείων" }));
      return screen.findByRole("dialog");
    };

    const before1 = await mount(matterUrl, client);
    const dialogBefore = await openEdit();
    expect(await within(dialogBefore).findByRole("checkbox", { name: /^Δημήτρης Αλεξίου/ })).toBeInTheDocument();
    expect(within(dialogBefore).queryByRole("checkbox", { name: /^Μαρίνα Κώστα/ })).toBeNull();
    await userEvent.keyboard("{Escape}");
    before1.unmount();

    const settings = await mount("/settings/users", client);
    await within(main()).findAllByText(literal("Σοφία Καραγιάννη"));
    const name = await openAddForm(/(Προσθήκη|Νέος)[^]*συνεργάτ/, /^Ονοματεπώνυμο/);
    await fill(name, "Μαρίνα Κώστα");
    await fill(getField(/^(Ρόλος|Ιδιότητα)/), "Συμβολαιογράφος Καλαμαριάς");
    await submitFrom(name);

    await waitFor(() => expect(api.count("POST", "/externals")).toBe(1));
    expect(api.bodies("POST", "/externals")[0]).toMatchObject({ fullName: "Μαρίνα Κώστα", roleTitle: "Συμβολαιογράφος Καλαμαριάς" });
    expect(api.count("POST", "/users"), "no sign-in is created for an external associate").toBe(0);
    const heading = screen.getByRole("heading", { name: "Εξωτερικοί συνεργάτες (χωρίς σύνδεση)" });
    await waitFor(() => expect(within(main()).queryAllByText(literal("Μαρίνα Κώστα"))).not.toHaveLength(0));
    for (const shown of within(main()).getAllByText(literal("Μαρίνα Κώστα"))) expect(before(heading, shown), "listed under the heading").toBe(true);
    expect(smallestElementWith(main(), ["Μαρίνα Κώστα", "Συμβολαιογράφος Καλαμαριάς"])).not.toBeNull();
    settings.unmount();

    await mount(matterUrl, client);
    const dialogAfter = await openEdit();
    expect(await within(dialogAfter).findByRole("checkbox", { name: /^Μαρίνα Κώστα/ }), "she can be added to the matter's people").toBeInTheDocument();
  });
});

describe("Ευρετήριο › Καταγραφή πρόσβασης", () => {
  usePinnedBrowserClock();

  const dataRows = (): HTMLElement[] =>
    within(main())
      .getAllByRole("row")
      .filter((row) => within(row).queryAllByRole("columnheader").length === 0);

  it("AC-ADMIN-11: MT filters the access log by client ΒΟΡΤΥΠ and its newest row shows the time 10:15, NP, 'ανάγνωση' and 'καρτέλα πελάτη'", async () => {
    const api = installAdminApi();
    await mount("/settings/audit");
    await waitFor(() => expect(dataRows()).toHaveLength(api.auditRows.length));

    const client = await findField(/^Πελάτης/);
    if (client instanceof HTMLSelectElement) {
      await fill(client, /Βορειοελλαδική|ΒΟΡΤΥΠ/);
    } else {
      await userEvent.clear(client);
      await userEvent.type(client, "ΒΟΡΤΥΠ");
      await userEvent.click(await screen.findByRole("option", { name: /Βορειοελλαδική|ΒΟΡΤΥΠ/ }));
    }
    await waitFor(() => expect(api.calls.some((call) => call.path === "/audit" && call.search.includes(`clientId=${ids.client("c1")}`))).toBe(true));
    const wanted = api.auditRows.filter((row) => row.clientId === ids.client("c1")).length;
    await waitFor(() => expect(dataRows()).toHaveLength(wanted));
    const newest = norm(dataRows()[0]?.textContent);
    expect(newest).toContain("10:15");
    expect(newest).toContain("Νίκος Παπαδάκης");
    expect(newest).toContain("ανάγνωση");
    expect(newest).toContain("καρτέλα πελάτη");
  });
});

describe("Ευρετήριο for a colleague without administration rights", () => {
  usePinnedBrowserClock();

  it("AC-ADMIN-1: NP opens /settings and sees categories, templates and users without any add, edit, review, invite, rate or associate control, and there is no 'Καταγραφή πρόσβασης' tab", async () => {
    const api: AdminApi = installAdminApi({ user: "NP" });
    const sections: [string, string][] = [
      ["/settings/categories", "Κληρονομικό"],
      ["/settings/templates", "Αποδοχή κληρονομιάς"],
      ["/settings/users", "Μαρία Θεοδωρίδου"],
    ];
    for (const [url, content] of sections) {
      const rendered = await mount(url);
      await within(main()).findAllByText(literal(content));
      await waitFor(() => expect(api.answered("GET /me")).toBe(true));
      for (const tab of ["Κατηγορίες", "Πρότυπα", "Χρήστες και αμοιβές"]) {
        expect(screen.getByRole("link", { name: tab }), `${tab} on ${url}`).toBeInTheDocument();
      }
      expect(screen.queryByRole("link", { name: "Καταγραφή πρόσβασης" }), `no access log tab on ${url}`).toBeNull();
      expect(adminControls(main()), `controls on ${url}`).toEqual([]);
      expect(nav.history, "no redirect away from the section").toEqual([]);
      rendered.unmount();
    }
  });
});
