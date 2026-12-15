// Wave 2 acceptance, Νέος φάκελος and the named dates of a matter opened from a template. Component level: /matters/new
// and the matter page are rendered by their route path inside the signed-in layout, with the demo seed, the wave 2
// templates (GET /templates) and the writes (POST /matters, PUT anchor-dates) served by MSW. The expected steps are what
// `instantiateTemplate` of the shared package gives for the inputs on the screen.
import { instantiateTemplate } from "@nomodesk/shared";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ids, personName } from "../fixtures/demo-api";
import { installDemoApiW2, templatesResponse } from "../fixtures/demo-api-w2";
import { errorTextOf, literal, main, norm, smallestElementWith, within } from "../fixtures/dom";
import { nav, renderRouteW2 } from "../fixtures/route-w2";
import { GREEK_LETTERS, dmy, editRowOf, readRowOf, readable, usePinnedBrowserClock } from "../fixtures/w2-dom";

vi.mock("next/navigation", async () => (await import("../fixtures/route")).navigationModule);

const RAFAILIDIS = ids.client("c2");
const OPEN_BUTTON = "Άνοιγμα φακέλου";
const DEATH_STEP = "Δήλωση φόρου κληρονομιάς (myPROPERTY)";
const NO_DATE = "χωρίς ημερομηνία · συμπληρώστε «Ημερομηνία θανάτου»";

const inheritance = () => templatesResponse().templates.find((t) => t.id === ids.template("t1"))!;
const personKeyOfId = (id: string) => ["MT", "NP", "TL"].find((key) => ids.person(key) === id) as string;
const expectedSteps = (lead: string, anchorDates: Record<string, string | null> = {}) =>
  instantiateTemplate(inheritance(), { openedOn: "2026-12-14", leadPersonId: ids.person(lead), anchorDates });

const category = (name: string) => screen.getByRole("radio", { name: new RegExp(`^${name}`) });
const preview = () => screen.getByRole("complementary", { name: "Θα ανοίξει ως" });
const titleField = () => screen.getByRole("textbox", { name: /^Αντικείμενο/ });
const leadSelect = () => screen.getByRole("combobox", { name: /^Υπεύθυνος/ });
const clientSelect = () => screen.getByRole("combobox", { name: /^Πελάτης/ });

async function openNewMatter(url: string) {
  const api = installDemoApiW2();
  const rendered = await renderRouteW2(url);
  expect(rendered.found, "a page exists at /matters/new").toBe(true);
  await screen.findByRole("radiogroup", { name: /^Νομική κατηγορία/ });
  return { api, rendered: rendered as Extract<Awaited<ReturnType<typeof renderRouteW2>>, { found: true }> };
}

describe("Νέος φάκελος: category and template", () => {
  usePinnedBrowserClock();

  it("AC-NEWM-1: from the client card of Ραφαηλίδης the client is preset, the categories are a radio group in 5 groups with template counts, and choosing 'Κληρονομικό' preselects 'Αποδοχή κληρονομιάς' and fills the title", async () => {
    await openNewMatter(`/matters/new?clientId=${RAFAILIDIS}`);
    expect(clientSelect()).toHaveDisplayValue("Κωνσταντίνος Ραφαηλίδης");

    const group = screen.getByRole("radiogroup", { name: /^Νομική κατηγορία/ });
    expect(within(group).getAllByRole("radio")).toHaveLength(13);
    for (const name of ["Αστικό", "Εμπορικό", "Εργατικό & κοινωνική ασφάλιση", "Δημόσιο", "Δικονομικό"]) {
      expect(norm(group.textContent), name).toContain(name);
    }
    expect(smallestElementWith(group, ["Κληρονομικό", "2 πρότυπα"], ["Οικογενειακό"]), "count next to Κληρονομικό").not.toBeNull();
    expect(smallestElementWith(group, ["Οικογενειακό", "—"], ["Κληρονομικό"]), "dash next to Οικογενειακό").not.toBeNull();

    await userEvent.click(category("Κληρονομικό"));
    const templates = await screen.findByRole("radiogroup", { name: /Πρότυπο διαδικασίας/ });
    expect(within(templates).getByRole("radio", { name: /^Αποδοχή κληρονομιάς/ })).toBeChecked();
    expect(within(templates).getByRole("radio", { name: /^Δημοσίευση διαθήκης/ })).not.toBeChecked();
    expect(within(templates).getByRole("radio", { name: /^Χωρίς πρότυπο/ })).not.toBeChecked();
    expect(titleField()).toHaveValue("Αποδοχή κληρονομιάς — ");
  });

  it("AC-NEWM-2: with 'Κληρονομικό', 'Αποδοχή κληρονομιάς' and lead MT, changing the lead to NP shows the preview 'Θα ανοίξει ως' with Φ-2026/067, 6 steps with owner, date and note, and the two lead-owned steps now NP", async () => {
    await openNewMatter(`/matters/new?clientId=${RAFAILIDIS}`);
    await userEvent.click(category("Κληρονομικό"));
    await screen.findByRole("radiogroup", { name: /Πρότυπο διαδικασίας/ });
    expect(leadSelect()).toHaveDisplayValue(personName("MT"));

    const titles = inheritance().steps.map((s) => s.title);
    const check = (lead: string) => {
      const steps = expectedSteps(lead);
      const area = preview();
      expect(norm(area.textContent)).toContain("Φ-2026/067");
      expect(norm(area.textContent)).toContain("Κληρονομικό");
      steps.forEach((expected, index) => {
        const templateStep = inheritance().steps[index]!;
        const row = readRowOf(expected.title, titles.filter((t) => t !== expected.title), area);
        const text = readable(row);
        expect(text, `owner of "${expected.title}"`).toContain(personName(personKeyOfId(expected.ownerPersonId)));
        expect(text, `note of "${expected.title}"`).toContain(templateStep.howNote as string);
        if (expected.dueOn) {
          const [, month, day] = expected.dueOn.split("-");
          expect(text, `date of "${expected.title}"`).toContain(`${day}/${month}`);
        } else {
          expect(text, `date of "${expected.title}"`).toContain("χωρίς ημερομηνία");
        }
      });
      expect(steps).toHaveLength(6);
    };
    check("MT");

    await userEvent.selectOptions(leadSelect(), personName("NP"));
    await waitFor(() => {
      const row = readRowOf("Ενημέρωση πελάτη για την υπογραφή της πράξης αποδοχής", titles.filter((t) => !t.startsWith("Ενημέρωση πελάτη")), preview());
      expect(readable(row)).toContain(personName("NP"));
    });
    check("NP");
    const leadRow = readRowOf("Υπογραφή πράξης αποδοχής στον συμβολαιογράφο", titles.filter((t) => !t.startsWith("Υπογραφή")), preview());
    expect(readable(leadRow)).not.toContain(personName("MT"));
  });

  it("AC-NEWM-3: filling 'Ημερομηνία θανάτου' with 14/07/2026 turns the myPROPERTY step from 'χωρίς ημερομηνία · συμπληρώστε «Ημερομηνία θανάτου»' into 'Προθεσμία' 14/01/2027", async () => {
    await openNewMatter(`/matters/new?clientId=${RAFAILIDIS}`);
    await userEvent.click(category("Κληρονομικό"));
    await screen.findByRole("radiogroup", { name: /Πρότυπο διαδικασίας/ });
    const others = inheritance().steps.map((s) => s.title).filter((t) => t !== DEATH_STEP);

    expect(readable(readRowOf(DEATH_STEP, others, preview()))).toContain(NO_DATE);

    const field = screen.getByRole("textbox", { name: /^Ημερομηνία θανάτου/ });
    await userEvent.type(field, "14/07/2026");
    await userEvent.tab();
    await waitFor(() => expect(readable(readRowOf(DEATH_STEP, others, preview()))).toContain("14/01/2027"));
    const row = readable(readRowOf(DEATH_STEP, others, preview()));
    expect(row).toContain("Προθεσμία");
    expect(row).not.toContain("χωρίς ημερομηνία");
    expect(expectedSteps("MT", { [`Ημερομηνία θανάτου`]: "2026-07-14" }).find((s) => s.title === DEATH_STEP)?.dueOn).toBe("2027-01-14");
  });

  it("AC-NEWM-4: choosing 'Οικογενειακό' offers only 'Χωρίς πρότυπο', the preview says no steps will be created, and opening the matter gives a page with 'Κανένα ανοιχτό βήμα.'", async () => {
    const { api, rendered } = await openNewMatter(`/matters/new?clientId=${RAFAILIDIS}`);
    await userEvent.click(category("Οικογενειακό"));

    const templates = await screen.findByRole("radiogroup", { name: /Πρότυπο διαδικασίας/ });
    const radios = within(templates).getAllByRole("radio");
    expect(radios).toHaveLength(1);
    expect(radios[0]).toHaveAccessibleName(/^Χωρίς πρότυπο/);
    expect(norm(preview().textContent)).toContain("Χωρίς πρότυπο: ο φάκελος ανοίγει μόνο με χρονολόγιο.");

    await userEvent.type(titleField(), "Συναινετικό διαζύγιο");
    await userEvent.click(screen.getByRole("button", { name: OPEN_BUTTON }));
    await waitFor(() => expect(api.count("POST", "/matters")).toBe(1));
    const body = api.bodies("POST", "/matters")[0] as Record<string, unknown>;
    expect(body).toMatchObject({ clientId: RAFAILIDIS, categoryId: ids.category("oik"), title: "Συναινετικό διαζύγιο" });
    expect(body.templateId ?? null).toBeNull();

    await waitFor(() => expect(nav.history.at(-1)).toMatch(/^\/matters\/[0-9a-f-]{36}\?opened=1$/));
    const target = nav.history.at(-1) as string;
    rendered.unmount();
    const page = await renderRouteW2(target);
    expect(page.found, "a page exists at /matters/<id>").toBe(true);
    expect(await screen.findByText("Κανένα ανοιχτό βήμα.")).toBeInTheDocument();
  });
});

describe("Νέος φάκελος: what is checked and what is said about the template", () => {
  usePinnedBrowserClock();

  it("AC-NEWM-6: from Φάκελοι with no client chosen and the title left as 'Αποδοχή κληρονομιάς — ', 'Άνοιγμα φακέλου' creates nothing and the client and title fields each show a Greek error", async () => {
    const { api } = await openNewMatter("/matters/new");
    await userEvent.click(category("Κληρονομικό"));
    await screen.findByRole("radiogroup", { name: /Πρότυπο διαδικασίας/ });
    expect(titleField()).toHaveValue("Αποδοχή κληρονομιάς — ");

    await userEvent.click(screen.getByRole("button", { name: OPEN_BUTTON }));
    await waitFor(() => expect(clientSelect()).toHaveAttribute("aria-invalid", "true"));
    expect(titleField()).toHaveAttribute("aria-invalid", "true");
    expect(errorTextOf(clientSelect())).toMatch(GREEK_LETTERS);
    expect(errorTextOf(titleField())).toMatch(GREEK_LETTERS);
    expect(api.count("POST", "/matters")).toBe(0);
  });

  it("AC-NEWM-9: the template that was never reviewed shows 'Το πρότυπο δεν έχει ελεγχθεί ακόμη από δικηγόρο του γραφείου.' in the preview and the reviewed one does not", async () => {
    await openNewMatter(`/matters/new?clientId=${RAFAILIDIS}`);
    await userEvent.click(category("Κληρονομικό"));
    const templates = await screen.findByRole("radiogroup", { name: /Πρότυπο διαδικασίας/ });
    const notice = "Το πρότυπο δεν έχει ελεγχθεί ακόμη από δικηγόρο του γραφείου.";

    expect(within(templates).getByRole("radio", { name: /^Αποδοχή κληρονομιάς/ })).toBeChecked();
    expect(norm(preview().textContent)).toContain(notice);

    await userEvent.click(within(templates).getByRole("radio", { name: /^Δημοσίευση διαθήκης/ }));
    await waitFor(() => expect(norm(preview().textContent)).toContain("Σύνταξη αίτησης δημοσίευσης διαθήκης"));
    expect(norm(preview().textContent)).not.toContain(notice);

    await userEvent.click(within(templates).getByRole("radio", { name: /^Αποδοχή κληρονομιάς/ }));
    await waitFor(() => expect(norm(preview().textContent)).toContain(notice));
  });
});

describe("a matter opened without its named date", () => {
  usePinnedBrowserClock();

  it("AC-NEWM-11: setting 'Ημερομηνία θανάτου' under 'Ημερομηνίες αναφοράς' to 14/07/2026 changes the myPROPERTY step from 'χωρίς ημερομηνία' to 14/01/2027 with the word 'Προθεσμία'", async () => {
    const api = installDemoApiW2();
    const opened = api.openMatter({
      clientId: RAFAILIDIS,
      categoryId: ids.category("klir"),
      templateId: ids.template("t1"),
      title: "Αποδοχή κληρονομιάς — αγρός Λαγκαδά",
      leadPersonId: ids.person("MT"),
    });
    const rendered = await renderRouteW2(`/matters/${opened.matterId}`);
    expect(rendered.found, "a page exists at /matters/<id>").toBe(true);
    await screen.findByRole("heading", { level: 1, name: /Αποδοχή κληρονομιάς — αγρός Λαγκαδά/ });
    const others = inheritance().steps.map((s) => s.title).filter((t) => t !== DEATH_STEP);
    expect(readable(readRowOf(DEATH_STEP, others))).toContain("χωρίς ημερομηνία");

    const section = (await screen.findByRole("heading", { name: "Ημερομηνίες αναφοράς" })).closest("section, [role='region'], div") as HTMLElement;
    const field = within(section).getByRole("textbox", { name: /^Ημερομηνία θανάτου/ });
    await userEvent.type(field, "14/07/2026");
    await userEvent.click(within(section).getByRole("button", { name: "Αποθήκευση" }));

    await waitFor(() => expect(api.count("PUT", `/matters/${opened.matterId}/anchor-dates`)).toBe(1));
    expect(api.bodies("PUT", `/matters/${opened.matterId}/anchor-dates`)[0]).toEqual({ anchorDates: { "Ημερομηνία θανάτου": "2026-07-14" } });
    await waitFor(() => expect(readable(readRowOf(DEATH_STEP, others))).toContain(dmy("2027-01-14")));
    const row = readable(readRowOf(DEATH_STEP, others));
    expect(row).toContain("Προθεσμία");
    expect(row).not.toContain("χωρίς ημερομηνία");
  });
});

describe("the magic moment of a new matter", () => {
  usePinnedBrowserClock();

  it("AC-MAGIC-4: from the client card of Ραφαηλίδης, 'Νέος φάκελος', 'Κληρονομικό', one title field and 'Άνοιγμα φακέλου' land on the matter page with the notice and 6 steps in edit mode, each with an owner", async () => {
    const api = installDemoApiW2();
    const card = await renderRouteW2(`/clients/${RAFAILIDIS}`);
    expect(card.found, "a page exists at /clients/<id>").toBe(true);
    await screen.findByRole("heading", { level: 1, name: "Κωνσταντίνος Ραφαηλίδης" });
    // Click 1 is on this link; the page it opens is rendered below with the URL it points at.
    const link = within(main()).getAllByRole("link", { name: "Νέος φάκελος" })[0] as HTMLElement;
    expect(link).toHaveAttribute("href", `/matters/new?clientId=${RAFAILIDIS}`);
    (card as Extract<typeof card, { found: true }>).unmount();

    const form = await renderRouteW2(link.getAttribute("href") as string);
    expect(form.found, "a page exists at /matters/new").toBe(true);
    await screen.findByRole("radiogroup", { name: /^Νομική κατηγορία/ });
    await userEvent.click(category("Κληρονομικό")); // click 2
    await screen.findByRole("radiogroup", { name: /Πρότυπο διαδικασίας/ });
    await userEvent.type(titleField(), "αγρός Λαγκαδά"); // the one field
    await userEvent.click(screen.getByRole("button", { name: OPEN_BUTTON })); // click 3

    await waitFor(() => expect(api.count("POST", "/matters")).toBe(1));
    expect(api.bodies("POST", "/matters")[0]).toMatchObject({
      clientId: RAFAILIDIS,
      categoryId: ids.category("klir"),
      templateId: ids.template("t1"),
      title: "Αποδοχή κληρονομιάς — αγρός Λαγκαδά",
      leadPersonId: ids.person("MT"),
    });
    await waitFor(() => expect(nav.history.at(-1)).toMatch(/^\/matters\/[0-9a-f-]{36}\?opened=1$/));
    (form as Extract<typeof form, { found: true }>).unmount();
    const page = await renderRouteW2(nav.history.at(-1) as string);
    expect(page.found, "a page exists at /matters/<id>").toBe(true);

    expect(await screen.findByText(literal("Ο φάκελος άνοιξε με το πρότυπο «Αποδοχή κληρονομιάς»"))).toBeInTheDocument();
    const steps = inheritance().steps.map((s) => s.title);
    expect(within(main()).getAllByRole("textbox", { name: /^Κείμενο βήματος:/ })).toHaveLength(6);
    for (const title of steps) {
      const row = editRowOf(title);
      const owner = within(row).getByRole("combobox", { name: /^Υπεύθυνος βήματος:/ }) as HTMLSelectElement;
      expect(owner.value, `owner of "${title}"`).not.toBe("");
    }
  });
});
