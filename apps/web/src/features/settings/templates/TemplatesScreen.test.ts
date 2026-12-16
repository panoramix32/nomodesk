// Builder tests of the templates section: what each state and each failure leaves on the screen and in the requests.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { API, ids } from "../../../../test/fixtures/demo-api";
import { installAdminApi } from "../../../../test/fixtures/demo-api-w3-admin";
import { renderRouteW3 } from "../../../../test/fixtures/route-w3-admin";
import { server } from "../../../../test/setup/server";

vi.mock("next/navigation", async () => (await import("../../../../test/fixtures/route")).navigationModule);

const UNREVIEWED = "Το πρότυπο δεν έχει ελεγχθεί ακόμη από δικηγόρο του γραφείου.";
const UNREVIEWED_MARK = "μη ελεγμένο";

/** Mounts the section and waits until the signed-in frame (not the loading page) and the cards are on screen. */
async function open(user: "MT" | "NP" = "MT") {
  const api = installAdminApi({ user });
  const rendered = await renderRouteW3("/settings/templates");
  expect(rendered.found).toBe(true);
  await screen.findByRole("link", { name: "Κατηγορίες" });
  await screen.findAllByText("Αποδοχή κληρονομιάς");
  return api;
}

const editor = () => screen.getByRole("form", { name: /^(Νέο πρότυπο|Επεξεργασία του προτύπου)/ });

async function openNew() {
  await userEvent.click(await screen.findByRole("button", { name: /^Νέο πρότυπο/ }));
  return within(await screen.findByRole("form", { name: "Νέο πρότυπο" }));
}

async function openEdit(name: string) {
  await userEvent.click(await screen.findByRole("button", { name: `Επεξεργασία: ${name}` }));
  return within(await screen.findByRole("form", { name: `Επεξεργασία του προτύπου «${name}»` }));
}

async function setText(field: HTMLElement, text: string) {
  await userEvent.clear(field);
  if (text !== "") await userEvent.type(field, text);
}

/** A new template that the schema accepts: a name, the category 'Εταιρικό' and one titled step. */
async function fillMinimal(name = "Σύσταση Ι.Κ.Ε.") {
  const form = await openNew();
  await setText(form.getByLabelText(/^Όνομα/), name);
  await userEvent.selectOptions(form.getByLabelText(/^Κατηγορία/), "Εταιρικό");
  await userEvent.click(form.getByRole("button", { name: /^Προσθήκη βήματος/ }));
  await setText(form.getByLabelText(/^Τίτλος βήματος/), "Κατάρτιση καταστατικού");
  return form;
}

const submitNew = (form: ReturnType<typeof within>) => userEvent.click(form.getByRole("button", { name: "Δημιουργία προτύπου" }));

describe("the templates section", () => {
  it("draws no admin control until the role is known, then shows them to an administrator", async () => {
    installAdminApi();
    await renderRouteW3("/settings/templates");
    expect(screen.queryByRole("button", { name: /^Νέο πρότυπο/ })).toBeNull();
    expect(screen.queryAllByRole("button", { name: /^Επεξεργασία/ })).toHaveLength(0);
    expect(await screen.findByRole("button", { name: /^Νέο πρότυπο/ })).toBeInTheDocument();
    expect(await screen.findAllByRole("button", { name: /^Επεξεργασία: / })).toHaveLength(9);
  });

  it("shows a colleague the cards with the review mark and no control", async () => {
    await open("NP");
    expect(await screen.findByText(/οι διαχειριστές του γραφείου/)).toBeInTheDocument();
    const main = within(screen.getByRole("main"));
    expect(main.queryByRole("button")).toBeNull();
    expect(main.queryAllByRole("textbox")).toHaveLength(0);
    expect(screen.getAllByText(UNREVIEWED), "the sentence stands once on the page").toHaveLength(1);
    expect(screen.getAllByText(UNREVIEWED_MARK), "each unreviewed card carries a mark").toHaveLength(8);
    expect(screen.getAllByText(/^Ελέγχθηκε/)).toHaveLength(1);
  });

  it("shows the timing from a named date, the deadline mark and the owner of a step", async () => {
    await open();
    const card = screen.getByRole("article", { name: /^Αποδοχή κληρονομιάς/ });
    expect(within(card).getByText(/^Ημερομηνίες αναφοράς: «Ημερομηνία θανάτου»/)).toBeInTheDocument();
    const row = within(card).getByText("Δήλωση φόρου κληρονομιάς (myPROPERTY)").closest("li") as HTMLElement;
    expect(row).toHaveTextContent("Προθεσμία");
    expect(row).toHaveTextContent("+6 μήνες από «Ημερομηνία θανάτου»");
    expect(row).toHaveTextContent("Πώς: Υποβολή μέσω myPROPERTY");
  });

  it("offers the people with a login as owners, and the matter lead", async () => {
    await open();
    const form = await openNew();
    await userEvent.click(form.getByRole("button", { name: /^Προσθήκη βήματος/ }));
    const owner = form.getByLabelText(/^Υπεύθυνος/) as HTMLSelectElement;
    const names = Array.from(owner.options).map((option) => option.textContent);
    expect(names[0]).toBe("Υπεύθυνος φακέλου");
    expect(names).toContain("Μαρία Θεοδωρίδου");
    expect(names).not.toContain("Σοφία Καραγιάννη");
  });
});

describe("creating a template", () => {
  it("puts the cursor in the name field when the editor opens and back on the add button when it is cancelled", async () => {
    await open();
    const form = await openNew();
    expect(form.getByLabelText(/^Όνομα/)).toHaveFocus();
    await userEvent.click(form.getByRole("button", { name: "Άκυρο" }));
    await waitFor(() => expect(screen.getByRole("button", { name: /^Νέο πρότυπο/ })).toHaveFocus());
  });

  it("refuses an empty form before any request and puts focus on the first field", async () => {
    const api = await open();
    const form = await openNew();
    await userEvent.click(form.getByRole("button", { name: "Δημιουργία προτύπου" }));
    expect(form.getByLabelText(/^Όνομα/)).toHaveAttribute("aria-invalid", "true");
    expect(form.getByLabelText(/^Όνομα/)).toHaveFocus();
    expect(form.getByLabelText(/^Κατηγορία/)).toHaveAttribute("aria-invalid", "true");
    expect(api.count("POST", "/templates")).toBe(0);
  });

  it("checks the offset with the shared schema and sends nothing while it is wrong", async () => {
    const api = await open();
    const form = await fillMinimal();
    await setText(form.getByLabelText(/^Μετά από/), "3651");
    await submitNew(form);
    const offset = form.getByLabelText(/^Μετά από/);
    expect(offset).toHaveAttribute("aria-invalid", "true");
    expect(offset).toHaveFocus();
    expect(form.getByText(/ακέραιο αριθμό από 0 έως 3650/)).toBeInTheDocument();
    expect(api.count("POST", "/templates")).toBe(0);
    await setText(offset, "30");
    await submitNew(form);
    await waitFor(() => expect(api.count("POST", "/templates")).toBe(1));
    expect(api.bodies("POST", "/templates")[0]).toMatchObject({ steps: [{ offsetValue: 30, offsetUnit: "days", ownerMode: "lead" }] });
  });

  it("refuses the 31st step and the 6th named date in the form, with a message and without a request", async () => {
    const api = await open();
    const form = await openNew();
    const addStep = form.getByRole("button", { name: /^Προσθήκη βήματος/ });
    for (let i = 0; i < 30; i += 1) fireEvent.click(addStep);
    expect(form.getAllByLabelText(/^Τίτλος βήματος/)).toHaveLength(30);
    expect(form.queryByText(/έως 30 βήματα/)).toBeNull();
    fireEvent.click(addStep);
    expect(form.getAllByLabelText(/^Τίτλος βήματος/)).toHaveLength(30);
    expect(form.getByText(/έως 30 βήματα/)).toBeInTheDocument();

    const addDate = form.getByRole("button", { name: /^Νέα ημερομηνία αναφοράς/ });
    for (let i = 0; i < 5; i += 1) fireEvent.click(addDate);
    expect(form.getAllByLabelText(/^Ημερομηνία αναφοράς \d/)).toHaveLength(5);
    fireEvent.click(addDate);
    expect(form.getAllByLabelText(/^Ημερομηνία αναφοράς \d/)).toHaveLength(5);
    expect(form.getByText(/έως 5 ημερομηνίες αναφοράς/)).toBeInTheDocument();
    expect(api.recorded.filter((request) => request.method !== "GET")).toEqual([]);
  });

  it("sends one request for a double click", async () => {
    const api = await open();
    const form = await fillMinimal();
    await userEvent.dblClick(form.getByRole("button", { name: "Δημιουργία προτύπου" }));
    await waitFor(() => expect(screen.queryByRole("form", { name: "Νέο πρότυπο" })).toBeNull());
    expect(api.count("POST", "/templates")).toBe(1);
  });

  it("keeps every typed value and marks the name on a duplicate, then saves once the name is changed", async () => {
    await open();
    server.use(
      http.post(
        `${API}/templates`,
        () => HttpResponse.json({ code: "validation.failed", errors: [{ path: "name", code: "template.duplicate-name" }] }, { status: 409 }),
        { once: true },
      ),
    );
    const form = await fillMinimal("Αύξηση μετοχικού κεφαλαίου Α.Ε.");
    await submitNew(form);
    const name = form.getByLabelText(/^Όνομα/);
    await waitFor(() => expect(name).toHaveAttribute("aria-invalid", "true"));
    expect(name).toHaveFocus();
    expect(form.getByText(/Υπάρχει ήδη πρότυπο με αυτό το όνομα/)).toBeInTheDocument();
    expect(name).toHaveValue("Αύξηση μετοχικού κεφαλαίου Α.Ε.");
    expect(form.getByLabelText(/^Τίτλος βήματος/)).toHaveValue("Κατάρτιση καταστατικού");
    expect(form.getByLabelText(/^Κατηγορία/)).toHaveValue(ids.category("etair"));

    await setText(name, "Αύξηση μετοχικού κεφαλαίου Ι.Κ.Ε.");
    await submitNew(form);
    await waitFor(() => expect(screen.queryByRole("form", { name: "Νέο πρότυπο" })).toBeNull());
  });

  it("shows the field codes of text faults on the field in Greek", async () => {
    await open();
    server.use(
      http.post(
        `${API}/templates`,
        () => HttpResponse.json({ code: "validation.failed", errors: [{ path: "steps.0.title", code: "control-character" }] }, { status: 400 }),
        { once: true },
      ),
    );
    const form = await fillMinimal();
    await submitNew(form);
    const title = form.getByLabelText(/^Τίτλος βήματος/);
    await waitFor(() => expect(title).toHaveAttribute("aria-invalid", "true"));
    expect(form.getByText(/χαρακτήρες που δεν επιτρέπονται/)).toBeInTheDocument();
    expect(title).toHaveFocus();
  });

  it("does not repeat a create nobody answered: it reads the list, says what it found and waits for an explicit retry", async () => {
    await open();
    let posts = 0;
    server.use(
      http.post(
        `${API}/templates`,
        () => {
          posts += 1;
          return HttpResponse.error();
        },
        { once: true },
      ),
    );
    const form = await fillMinimal();
    await submitNew(form);
    const alert = await screen.findByRole("alert");
    await waitFor(() => expect(alert).toHaveTextContent("δεν υπάρχει στη λίστα"));
    expect(posts).toBe(1);
    expect(form.getByLabelText(/^Όνομα/)).toHaveValue("Σύσταση Ι.Κ.Ε.");
    expect(form.queryByRole("button", { name: "Δημιουργία προτύπου" })).toBeNull();
    await userEvent.click(within(alert).getByRole("button", { name: /^Αποθήκευση ξανά/ }));
    await waitFor(() => expect(screen.queryByRole("form", { name: "Νέο πρότυπο" })).toBeNull());
    expect(await screen.findByText("Κατάρτιση καταστατικού")).toBeInTheDocument();
  });

  it("takes the editor away after a refusal of the role, once the role is read again", async () => {
    const api = await open();
    const form = await fillMinimal();
    api.setUser("NP");
    await submitNew(form);
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Νέο πρότυπο/ })).toBeNull());
    expect(api.count("POST", "/templates")).toBe(1);
    expect(screen.queryByRole("form", { name: "Νέο πρότυπο" })).toBeNull();
    expect(await screen.findByText(/οι διαχειριστές του γραφείου/)).toBeInTheDocument();
  });
});

describe("the steps of the editor", () => {
  async function threeSteps() {
    const form = await openNew();
    const add = form.getByRole("button", { name: /^Προσθήκη βήματος/ });
    for (const title of ["Πρώτο", "Δεύτερο", "Τρίτο"]) {
      await userEvent.click(add);
      const titles = form.getAllByLabelText(/^Τίτλος βήματος/);
      await setText(titles.at(-1) as HTMLElement, title);
    }
    return form;
  }
  const titlesOf = (form: ReturnType<typeof within>) => form.getAllByLabelText(/^Τίτλος βήματος/).map((field) => (field as HTMLTextAreaElement).value);

  it("moves a step with the button, keeps focus on the moved step's control and announces the new position", async () => {
    await open();
    const form = await threeSteps();
    await userEvent.click(form.getByRole("button", { name: "Μετακίνηση του βήματος 2 προς τα πάνω" }));
    expect(titlesOf(form)).toEqual(["Δεύτερο", "Πρώτο", "Τρίτο"]);
    expect(form.getByRole("button", { name: "Μετακίνηση του βήματος 1 προς τα πάνω" })).toBeDisabled();
    // The moved step is the first now: its up button is disabled, so focus is on its down button.
    expect(form.getByRole("button", { name: "Μετακίνηση του βήματος 1 προς τα κάτω" })).toHaveFocus();
    expect(form.getByRole("status")).toHaveTextContent("Το βήμα «Δεύτερο» είναι τώρα στη θέση 1 από 3.");
  });

  it("moves focus to a neighbour when a step is removed, and puts the step back with the undo", async () => {
    await open();
    const form = await threeSteps();
    await userEvent.click(form.getByRole("button", { name: "Αφαίρεση του βήματος 2" }));
    expect(titlesOf(form)).toEqual(["Πρώτο", "Τρίτο"]);
    expect(form.getAllByLabelText(/^Τίτλος βήματος/)[1]).toHaveFocus();
    await userEvent.click(form.getByRole("button", { name: "Αναίρεση" }));
    expect(titlesOf(form)).toEqual(["Πρώτο", "Δεύτερο", "Τρίτο"]);
    expect(form.getAllByLabelText(/^Τίτλος βήματος/)[1]).toHaveFocus();
  });

  it("sends the order that is on screen and the owner, deadline mark and note of each step", async () => {
    const api = await open();
    const form = await threeSteps();
    await userEvent.selectOptions(form.getByLabelText(/^Κατηγορία/), "Εταιρικό");
    await setText(form.getByLabelText(/^Όνομα/), "Δοκιμαστικό");
    await userEvent.click(form.getByRole("button", { name: "Μετακίνηση του βήματος 3 προς τα πάνω" }));
    await userEvent.click(form.getAllByLabelText(/^Προθεσμία/)[0] as HTMLElement);
    await userEvent.type(form.getAllByLabelText(/^Πώς/)[0] as HTMLElement, "γραμμή 1{Enter}γραμμή 2");
    await userEvent.selectOptions(form.getAllByLabelText(/^Υπεύθυνος/)[1] as HTMLElement, "Μαρία Θεοδωρίδου");
    await submitNew(form);
    await waitFor(() => expect(api.count("POST", "/templates")).toBe(1));
    const body = api.bodies("POST", "/templates")[0] as { steps: Record<string, unknown>[] };
    expect(body.steps.map((step) => step.title)).toEqual(["Πρώτο", "Τρίτο", "Δεύτερο"]);
    expect(body.steps[0]).toMatchObject({ isDeadline: true, howNote: "γραμμή 1\nγραμμή 2", ownerMode: "lead" });
    expect(body.steps[1]).toMatchObject({ ownerMode: "person", ownerPersonId: ids.person("MT") });
  });

  it("cannot remove a named date that a step counts from, and says which steps", async () => {
    await open();
    const form = await openEdit("Αποδοχή κληρονομιάς");
    await userEvent.click(form.getByRole("button", { name: "Αφαίρεση της ημερομηνίας αναφοράς 1" }));
    expect(form.getByText(/χρησιμοποιείται από τα βήματα 3\./)).toBeInTheDocument();
    expect(form.getByLabelText(/^Ημερομηνία αναφοράς 1/)).toHaveValue("Ημερομηνία θανάτου");
  });
});

describe("editing a stored template", () => {
  it("sends the whole template in one replace, and asks first when that clears the review mark", async () => {
    const api = await open();
    const form = await openEdit("Δημοσίευση διαθήκης");
    expect(form.getByText(/Οι φάκελοι που έχουν ήδη ανοίξει από αυτό το πρότυπο δεν αλλάζουν/)).toBeInTheDocument();
    expect(form.getAllByLabelText(/^Τίτλος βήματος/)).toHaveLength(3);
    await setText(form.getAllByLabelText(/^Τίτλος βήματος/)[0] as HTMLElement, "Νέος τίτλος");
    expect(form.getByText(/η σήμανση αφαιρείται/)).toBeInTheDocument();
    await userEvent.click(form.getByRole("button", { name: "Αποθήκευση" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Να αφαιρεθεί η σήμανση ελέγχου;");
    expect(api.count("PUT", /^\/templates\//)).toBe(0);
    await userEvent.click(within(dialog).getByRole("button", { name: /^Αποθήκευση και αφαίρεση/ }));
    await waitFor(() => expect(screen.queryByRole("form", { name: /^Επεξεργασία/ })).toBeNull());
    const body = api.bodies("PUT", /^\/templates\//)[0] as { name: string; steps: unknown[]; anchors: unknown[]; categoryId: string };
    expect(body).toMatchObject({ name: "Δημοσίευση διαθήκης", categoryId: ids.category("klir"), anchors: [] });
    expect(body.steps).toHaveLength(3);
    expect(api.recorded.filter((request) => request.method === "PUT")).toHaveLength(1);
    const card = screen.getByRole("article", { name: /^Δημοσίευση διαθήκης/ });
    expect(within(card).getByText("Νέος τίτλος")).toBeInTheDocument();
    expect(within(card).getByText(UNREVIEWED_MARK)).toBeInTheDocument();
  });

  it("saves a change of the name alone without the warning, because the review mark stays", async () => {
    const api = await open();
    const form = await openEdit("Δημοσίευση διαθήκης");
    await setText(form.getByLabelText(/^Όνομα/), "Δημοσίευση διαθήκης (νέα)");
    expect(form.queryByText(/η σήμανση αφαιρείται/)).toBeNull();
    await userEvent.click(form.getByRole("button", { name: "Αποθήκευση" }));
    await waitFor(() => expect(screen.queryByRole("form", { name: /^Επεξεργασία/ })).toBeNull());
    expect(api.count("PUT", /^\/templates\//)).toBe(1);
    const card = screen.getByRole("article", { name: /^Δημοσίευση διαθήκης \(νέα\)/ });
    expect(within(card).getByText(/^Ελέγχθηκε/)).toBeInTheDocument();
  });

  it("asks before leaving the editor with unsaved changes, and not otherwise", async () => {
    await open();
    const form = await openEdit("Δημοσίευση διαθήκης");
    await userEvent.click(form.getByRole("button", { name: "Άκυρο" }));
    expect(screen.queryByRole("form", { name: /^Επεξεργασία/ })).toBeNull();
    const again = await openEdit("Δημοσίευση διαθήκης");
    await setText(again.getByLabelText(/^Όνομα/), "Άλλο");
    await userEvent.click(again.getByRole("button", { name: "Άκυρο" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Παραμονή" }));
    expect(screen.getByRole("form", { name: /^Επεξεργασία/ })).toBeInTheDocument();
    expect(within(editor()).getByLabelText(/^Όνομα/)).toHaveValue("Άλλο");
  });

  it("stops a save over a colleague's change, shows it and offers the stored version or an explicit replacement", async () => {
    const api = await open();
    const form = await openEdit("Δημοσίευση διαθήκης");
    await setText(form.getAllByLabelText(/^Τίτλος βήματος/)[1] as HTMLElement, "Δική μου αλλαγή");
    // A colleague saves a different first step in the meantime.
    const theirs = api.templates.find((template) => template.id === ids.template("t2"));
    theirs!.steps[0]!.title = "Αλλαγή του συναδέλφου";
    await userEvent.click(form.getByRole("button", { name: "Αποθήκευση" }));
    const alert = await screen.findByText("Ένας συνάδελφος άλλαξε αυτό το πρότυπο.");
    expect(alert).toBeInTheDocument();
    expect(api.count("PUT", /^\/templates\//)).toBe(0);
    expect(form.getAllByLabelText(/^Τίτλος βήματος/)[1]).toHaveValue("Δική μου αλλαγή");

    await userEvent.click(form.getByRole("button", { name: "Φόρτωση της αποθηκευμένης έκδοσης" }));
    // The draft is dirty: loading the stored version asks first, and "cancel" keeps the draft.
    const confirm = await screen.findByRole("dialog");
    await userEvent.click(within(confirm).getByRole("button", { name: "Άκυρο" }));
    expect(form.getAllByLabelText(/^Τίτλος βήματος/)[1]).toHaveValue("Δική μου αλλαγή");
    await userEvent.click(form.getByRole("button", { name: "Φόρτωση της αποθηκευμένης έκδοσης" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: /^Φόρτωση και απόρριψη/ }));
    expect(form.getAllByLabelText(/^Τίτλος βήματος/)[0]).toHaveValue("Αλλαγή του συναδέλφου");
    expect(form.getAllByLabelText(/^Τίτλος βήματος/)[1]).not.toHaveValue("Δική μου αλλαγή");
    expect(screen.queryByText("Ένας συνάδελφος άλλαξε αυτό το πρότυπο.")).toBeNull();
    expect(api.count("PUT", /^\/templates\//)).toBe(0);
  });

  it("stops the save when a colleague marked the template reviewed meanwhile, focuses the panel each time, and only then asks about the mark", async () => {
    const api = await open();
    const form = await openEdit("Αποδοχή κληρονομιάς");
    await setText(form.getAllByLabelText(/^Τίτλος βήματος/)[0] as HTMLElement, "Δική μου αλλαγή");
    expect(form.queryByText(/η σήμανση αφαιρείται/)).toBeNull();
    // A colleague marks it reviewed after the editor opened; the steps are the same.
    const theirs = api.templates.find((template) => template.id === ids.template("t1"))!;
    theirs.reviewedAt = "2026-12-14T09:00:00.000Z";
    theirs.reviewedBy = ids.person("MT");
    await userEvent.click(form.getByRole("button", { name: "Αποθήκευση" }));
    const panel = await screen.findByText("Ένας συνάδελφος άλλαξε αυτό το πρότυπο.");
    const alert = panel.closest("[role=alert]") as HTMLElement;
    await waitFor(() => expect(alert).toHaveFocus());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.count("PUT", /^\/templates\//)).toBe(0);

    // Pressing save again is not a silent no-op: the panel takes focus again.
    form.getByLabelText(/^Όνομα/).focus();
    await userEvent.click(form.getByRole("button", { name: "Αποθήκευση" }));
    await waitFor(() => expect(alert).toHaveFocus());
    expect(api.count("PUT", /^\/templates\//)).toBe(0);

    await userEvent.click(form.getByRole("button", { name: "Αντικατάσταση με το πρόχειρό μου" }));
    expect(form.getByText(/η σήμανση αφαιρείται/)).toBeInTheDocument();
    await userEvent.click(form.getByRole("button", { name: "Αποθήκευση" }));
    await userEvent.click(await screen.findByRole("button", { name: /^Αποθήκευση και αφαίρεση/ }));
    await waitFor(() => expect(api.count("PUT", /^\/templates\//)).toBe(1));
  });

  it("does not put a line break into a step title: Enter does nothing and pasted line breaks become spaces", async () => {
    await open();
    const form = await openNew();
    await userEvent.click(form.getByRole("button", { name: /^Προσθήκη βήματος/ }));
    const title = form.getByLabelText(/^Τίτλος βήματος/) as HTMLTextAreaElement;
    await userEvent.type(title, "α{Enter}β");
    expect(title.value).toBe("αβ");
    await userEvent.click(title);
    await userEvent.paste("γ\nδ");
    expect(title.value).toBe("αβγ δ");
  });

  it("replaces a colleague's version only after the explicit choice", async () => {
    const api = await open();
    const form = await openEdit("Δημοσίευση διαθήκης");
    await setText(form.getByLabelText(/^Όνομα/), "Δημοσίευση διαθήκης (νέα)");
    api.templates.find((template) => template.id === ids.template("t2"))!.steps[0]!.title = "Αλλαγή του συναδέλφου";
    await userEvent.click(form.getByRole("button", { name: "Αποθήκευση" }));
    await screen.findByText("Ένας συνάδελφος άλλαξε αυτό το πρότυπο.");
    expect(api.count("PUT", /^\/templates\//)).toBe(0);
    await userEvent.click(form.getByRole("button", { name: "Αντικατάσταση με το πρόχειρό μου" }));
    await userEvent.click(form.getByRole("button", { name: "Αποθήκευση" }));
    // The draft differs from the colleague's steps, so the review mark would go: that is asked as usual.
    await userEvent.click(await screen.findByRole("button", { name: /^Αποθήκευση και αφαίρεση/ }));
    await waitFor(() => expect(api.count("PUT", /^\/templates\//)).toBe(1));
    expect((api.bodies("PUT", /^\/templates\//)[0] as { steps: { title: string }[] }).steps[0]!.title).not.toBe("Αλλαγή του συναδέλφου");
  });

  it("says that a colleague archived the template and sends nothing", async () => {
    const api = await open();
    const form = await openEdit("Δημοσίευση διαθήκης");
    await setText(form.getByLabelText(/^Όνομα/), "Άλλο όνομα");
    api.templates.find((template) => template.id === ids.template("t2"))!.archived = true;
    await userEvent.click(form.getByRole("button", { name: "Αποθήκευση" }));
    await screen.findByText("Το πρότυπο αρχειοθετήθηκε.");
    expect(api.count("PUT", /^\/templates\//)).toBe(0);
    expect(form.getByLabelText(/^Όνομα/)).toHaveValue("Άλλο όνομα");
    expect(form.queryByRole("button", { name: "Αποθήκευση" })).toBeNull();
  });

  it("shows the sentence of a 409 template.archived that the API answers", async () => {
    await open();
    const form = await openEdit("Δημοσίευση διαθήκης");
    await setText(form.getByLabelText(/^Όνομα/), "Άλλο όνομα");
    server.use(http.put(`${API}/templates/:id`, () => HttpResponse.json({ code: "template.archived" }, { status: 409 })));
    await userEvent.click(form.getByRole("button", { name: "Αποθήκευση" }));
    const alert = await within(editor()).findByText(/Το πρότυπο δεν είναι πια διαθέσιμο\./);
    expect(alert).toBeInTheDocument();
    expect(form.getByLabelText(/^Όνομα/)).toHaveValue("Άλλο όνομα");
  });
});

describe("marking reviewed and archiving", () => {
  it("marks a template reviewed and drops the notice and the button", async () => {
    const api = await open();
    await userEvent.click(screen.getByRole("button", { name: "Σήμανση ως ελεγμένου: Αποδοχή κληρονομιάς" }));
    await waitFor(() => expect(api.count("POST", /\/review$/)).toBe(1));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Σήμανση ως ελεγμένου: Αποδοχή κληρονομιάς" })).toBeNull());
    const card = screen.getByRole("article", { name: /^Αποδοχή κληρονομιάς/ });
    expect(within(card).getByText(/^Ελέγχθηκε/)).toBeInTheDocument();
    expect(within(card).queryByText(UNREVIEWED_MARK)).toBeNull();
  });

  it("asks before archiving, says what it means, then drops the card", async () => {
    const api = await open();
    await userEvent.click(screen.getByRole("button", { name: "Αρχειοθέτηση: Συμμόρφωση GDPR" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("διατηρούν τα βήματά τους");
    expect(dialog).toHaveTextContent("δεν θα προσφέρουν πια");
    expect(api.count("DELETE", /^\/templates\//)).toBe(0);
    await userEvent.click(within(dialog).getByRole("button", { name: "Αρχειοθέτηση" }));
    await waitFor(() => expect(screen.queryByRole("article", { name: /^Συμμόρφωση GDPR/ })).toBeNull());
    expect(api.count("DELETE", /^\/templates\//)).toBe(1);
  });

  it("keeps the archive dialog open with the failure, a retry and a dismiss when the server faults", async () => {
    await open();
    server.use(http.delete(`${API}/templates/:id`, () => HttpResponse.json({ code: "internal" }, { status: 500 })));
    await userEvent.click(screen.getByRole("button", { name: "Αρχειοθέτηση: Συμμόρφωση GDPR" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Αρχειοθέτηση" }));
    const alert = await within(dialog).findByRole("alert");
    expect(within(alert).getByRole("button", { name: "Δοκιμάστε ξανά" })).toBeInTheDocument();
    await userEvent.click(within(alert).getByRole("button", { name: "Κλείσιμο" }));
    expect(within(dialog).queryByRole("alert")).toBeNull();
    expect(screen.getAllByText("Συμμόρφωση GDPR")).not.toHaveLength(0);
  });
});
