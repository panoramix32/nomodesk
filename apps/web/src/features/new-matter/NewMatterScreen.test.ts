// Builder tests of Νέος φάκελος: the guard against a double submit, the code of the answer, field errors from the API,
// a category whose only template is archived, the preview without a business date, and the way into the matter page.
import { PROBLEM_CONTENT_TYPE, TemplateListResponse } from "@nomodesk/shared";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { API, ids, problem } from "../../../test/fixtures/demo-api";
import { installDemoApiW2, templatesResponse } from "../../../test/fixtures/demo-api-w2";
import { installEmptyPractice } from "../../../test/fixtures/demo-api-w4";
import { messages } from "@/i18n/messages";
import { main, norm, within } from "../../../test/fixtures/dom";
import { nav, renderRouteW2 } from "../../../test/fixtures/route-w2";
import { server } from "../../../test/setup/server";

vi.mock("next/navigation", async () => (await import("../../../test/fixtures/route")).navigationModule);

const RAFAILIDIS = ids.client("c2");
const OPEN = "Άνοιγμα φακέλου";

async function openForm(override?: () => void, url = `/matters/new?clientId=${RAFAILIDIS}`) {
  const api = installDemoApiW2();
  override?.();
  const rendered = await renderRouteW2(url);
  expect(rendered.found).toBe(true);
  await screen.findByRole("radiogroup", { name: /^Νομική κατηγορία/ });
  return api;
}

const category = (name: string) => screen.getByRole("radio", { name: new RegExp(`^${name}`) });
const titleField = () => screen.getByRole("textbox", { name: /^Αντικείμενο/ });
const preview = () => screen.getByRole("complementary", { name: "Θα ανοίξει ως" });

function problemWithFields(errors: { path: string; code: string }[]) {
  return HttpResponse.json(
    { type: "about:blank", title: "HTTP 400", status: 400, code: "validation.failed", requestId: "req-test-0002", errors },
    { status: 400, headers: { "content-type": PROBLEM_CONTENT_TYPE } },
  );
}

describe("opening a matter from the form", () => {
  it("sends one request when the button is pressed twice", async () => {
    const api = await openForm();
    await userEvent.click(category("Κληρονομικό"));
    await userEvent.type(titleField(), "αγρός Λαγκαδά");
    await userEvent.dblClick(screen.getByRole("button", { name: OPEN }));
    await waitFor(() => expect(nav.history.at(-1)).toMatch(/\?opened=1$/));
    expect(api.count("POST", "/matters")).toBe(1);
  });

  it("goes to the page of the new matter with the opened parameter and says the code the server gave", async () => {
    const api = await openForm();
    await userEvent.click(category("Κληρονομικό"));
    await userEvent.type(titleField(), "αγρός Λαγκαδά");
    expect(within(preview()).getByText("Φ-2026/067")).toBeInTheDocument();
    // A colleague opens a matter after the preview was read: the preview's code is gone.
    api.openMatter({
      clientId: ids.client("c1"),
      categoryId: ids.category("oik"),
      title: "Άλλος φάκελος",
      leadPersonId: ids.person("MT"),
    });
    await userEvent.click(screen.getByRole("button", { name: OPEN }));
    await waitFor(() => expect(nav.history.at(-1)).toMatch(/^\/matters\/[0-9a-f-]{36}\?opened=1$/));
    expect(document.querySelector(".toast-region")?.textContent).toContain("Φ-2026/068");
    expect(document.querySelector(".toast-region")?.textContent).not.toContain("Φ-2026/067");
  });

  it("labels the code as a preview", async () => {
    await openForm();
    await userEvent.click(category("Κληρονομικό"));
    expect(within(preview()).getByText(/προεπισκόπηση κωδικού/)).toBeInTheDocument();
  });

  it("keeps a refused request on screen with the field it names, a retry and a dismiss", async () => {
    const api = await openForm();
    let refuse = true;
    server.use(
      http.post(`${API}/matters`, async ({ request }) => {
        const body = await request.json();
        api.recorded.push({ method: "POST", path: "/matters", body });
        return refuse ? problemWithFields([{ path: "leadPersonId", code: "person.not-user" }]) : HttpResponse.json({ matter: null }, { status: 500 });
      }),
    );
    await userEvent.click(category("Κληρονομικό"));
    await userEvent.type(titleField(), "αγρός Λαγκαδά");
    await userEvent.click(screen.getByRole("button", { name: OPEN }));

    const alert = await screen.findByText(/Ο φάκελος δεν άνοιξε\./);
    expect(alert).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: /^Υπεύθυνος/ })).toHaveAttribute("aria-invalid", "true");
    expect(nav.history).toEqual([]);

    // Still there after the user edits another field; gone only when dismissed.
    await userEvent.type(screen.getByRole("textbox", { name: /^Αντισυμβαλλόμενος/ }), "Ε.Π.Ε.");
    expect(screen.getByText(/Ο φάκελος δεν άνοιξε\./)).toBeInTheDocument();
    refuse = false;
    await userEvent.click(within(alert.parentElement as HTMLElement).getByRole("button", { name: "Κλείσιμο" }));
    expect(screen.queryByText(/Ο φάκελος δεν άνοιξε\./)).toBeNull();
    // The button works again after a failure (the guard is released).
    await userEvent.click(screen.getByRole("button", { name: OPEN }));
    await waitFor(() => expect(api.count("POST", "/matters")).toBe(2));
  });

  it("starts the matter page with the opened parameter and the chain in edit mode", async () => {
    const api = await openForm();
    await userEvent.click(category("Κληρονομικό"));
    await userEvent.type(titleField(), "αγρός Λαγκαδά");
    await userEvent.click(screen.getByRole("button", { name: OPEN }));
    await waitFor(() => expect(api.count("POST", "/matters")).toBe(1));
    expect(api.bodies("POST", "/matters")[0]).not.toHaveProperty("steps");
    await waitFor(() => expect(nav.history.at(-1)).toMatch(/\?opened=1$/));
  });
});

describe("what the form offers", () => {
  it("treats a category whose only template is archived like a category without a template", async () => {
    const answer = templatesResponse();
    await openForm(() =>
      server.use(
        http.get(`${API}/templates`, () =>
          HttpResponse.json(
            TemplateListResponse.parse({
              templates: answer.templates.map((template) => (template.id === ids.template("t3") ? { ...template, archived: true } : template)),
            }),
          ),
        ),
      ),
    );
    const group = screen.getByRole("radiogroup", { name: /^Νομική κατηγορία/ });
    expect(within(group).getByRole("radio", { name: /^Εμπράγματο/ }).closest("label")?.textContent).toContain("—");

    await userEvent.click(category("Εμπράγματο"));
    const templates = await screen.findByRole("radiogroup", { name: /Πρότυπο διαδικασίας/ });
    expect(within(templates).getAllByRole("radio")).toHaveLength(1);
    expect(within(templates).getByRole("radio", { name: /^Χωρίς πρότυπο/ })).toBeChecked();
    expect(screen.getByText(/δεν υπάρχει ακόμη πρότυπο διαδικασίας/)).toBeInTheDocument();
    expect(titleField()).toHaveValue("");
  });

  it("changes the proposed title with the template and keeps what the user wrote", async () => {
    await openForm();
    await userEvent.click(category("Κληρονομικό"));
    const templates = await screen.findByRole("radiogroup", { name: /Πρότυπο διαδικασίας/ });
    await userEvent.click(within(templates).getByRole("radio", { name: /^Δημοσίευση διαθήκης/ }));
    expect(titleField()).toHaveValue("Δημοσίευση διαθήκης — ");
    await userEvent.type(titleField(), "ιδιόγραφη");
    await userEvent.click(within(templates).getByRole("radio", { name: /^Αποδοχή κληρονομιάς/ }));
    expect(titleField()).toHaveValue("Δημοσίευση διαθήκης — ιδιόγραφη");
  });

  it("shows no date counted from the opening day while the business date is missing, and says so", async () => {
    installDemoApiW2();
    server.use(http.get(`${API}/business-date`, () => HttpResponse.json({}, { status: 500 })));
    const rendered = await renderRouteW2(`/matters/new?clientId=${RAFAILIDIS}`);
    expect(rendered.found).toBe(true);
    await screen.findByRole("radiogroup", { name: /^Νομική κατηγορία/ });
    await userEvent.click(category("Κληρονομικό"));
    await screen.findByRole("radiogroup", { name: /Πρότυπο διαδικασίας/ });
    expect(await within(preview()).findByText(/Η σημερινή ημερομηνία δεν φορτώθηκε/)).toBeInTheDocument();
    const first = within(preview()).getByText("Πιστοποιητικά θανάτου και πλησιεστέρων συγγενών").closest("li") as HTMLElement;
    expect(first.textContent).toContain("η ημερομηνία υπολογίζεται");
    expect(first.textContent).not.toMatch(/\d{2}\/\d{2}\/\d{4}/);
    // A step that hangs on an empty named date says what to fill, without needing the business date.
    const anchored = within(preview()).getByText("Δήλωση φόρου κληρονομιάς (myPROPERTY)").closest("li") as HTMLElement;
    expect(anchored.textContent).toContain("συμπληρώστε «Ημερομηνία θανάτου»");
  });

  it("sends the named dates that were filled and no steps", async () => {
    const api = await openForm();
    await userEvent.click(category("Κληρονομικό"));
    await userEvent.type(screen.getByRole("textbox", { name: /^Ημερομηνία θανάτου/ }), "14/07/2026");
    await userEvent.type(titleField(), "αγρός Λαγκαδά");
    await userEvent.click(screen.getByRole("button", { name: OPEN }));
    await waitFor(() => expect(api.count("POST", "/matters")).toBe(1));
    const body = api.bodies("POST", "/matters")[0] as Record<string, unknown>;
    expect(body.anchorDates).toEqual({ "Ημερομηνία θανάτου": "2026-07-14" });
    expect(body).not.toHaveProperty("steps");
  });

  it("refuses a named date that is not a date and creates nothing", async () => {
    const api = await openForm();
    await userEvent.click(category("Κληρονομικό"));
    await userEvent.type(screen.getByRole("textbox", { name: /^Ημερομηνία θανάτου/ }), "32/13/2026");
    await userEvent.type(titleField(), "αγρός Λαγκαδά");
    await userEvent.click(screen.getByRole("button", { name: OPEN }));
    expect(await screen.findAllByText(/Ημερομηνία σε μορφή ηη\/μμ\/εεεε/)).not.toHaveLength(0);
    expect(api.count("POST", "/matters")).toBe(0);
  });
});

describe("a template or category that is withdrawn while the form is open", () => {
  const withoutTemplate = (name: string) =>
    http.get(`${API}/templates`, () => {
      const answer = templatesResponse();
      return HttpResponse.json(TemplateListResponse.parse({ templates: answer.templates.filter((template) => template.name !== name) }));
    });

  async function openAndFailOnTemplate() {
    const api = await openForm();
    await userEvent.click(category("Κληρονομικό"));
    await userEvent.type(titleField(), "αγρός Λαγκαδά");
    server.use(
      http.post(`${API}/matters`, async ({ request }) => {
        api.recorded.push({ method: "POST", path: "/matters", body: await request.json() });
        // Somebody archived the template: from now on the list no longer offers it.
        server.use(withoutTemplate("Αποδοχή κληρονομιάς"));
        return problemWithFields([{ path: "templateId", code: "template.archived" }]);
      }),
    );
    await userEvent.click(screen.getByRole("button", { name: OPEN }));
    await screen.findByText(/δεν είναι πια διαθέσιμο/);
    return api;
  }

  it("clears the selection, says what was withdrawn and blocks submit and retry until the user chooses again", async () => {
    const api = await openAndFailOnTemplate();
    const templates = screen.getByRole("radiogroup", { name: /Πρότυπο διαδικασίας/ });
    for (const radio of within(templates).getAllByRole("radio")) expect(radio).not.toBeChecked();
    expect(screen.getByText(/«Αποδοχή κληρονομιάς»/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: OPEN })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Δοκιμή ξανά" })).toBeDisabled();
    expect(within(preview()).queryByText(/Χωρίς πρότυπο: ο φάκελος ανοίγει μόνο με χρονολόγιο/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: OPEN }));
    await userEvent.click(screen.getByRole("button", { name: "Δοκιμή ξανά" }));
    expect(api.count("POST", "/matters")).toBe(1);
  });

  it("lets the user choose another template and then sends it", async () => {
    const api = await openAndFailOnTemplate();
    const templates = screen.getByRole("radiogroup", { name: /Πρότυπο διαδικασίας/ });
    await userEvent.click(within(templates).getByRole("radio", { name: /^Δημοσίευση διαθήκης/ }));
    expect(screen.queryByText(/δεν είναι πια διαθέσιμο/)).toBeNull();
    server.use(http.post(`${API}/matters`, async ({ request }) => {
      api.recorded.push({ method: "POST", path: "/matters", body: await request.json() });
      return HttpResponse.json({}, { status: 500 });
    }));
    await userEvent.click(screen.getByRole("button", { name: OPEN }));
    await waitFor(() => expect(api.count("POST", "/matters")).toBe(2));
    expect((api.bodies("POST", "/matters")[1] as Record<string, unknown>).templateId).toBe(ids.template("t2"));
  });

  it("sends no template only after the user chose the option without one", async () => {
    const api = await openAndFailOnTemplate();
    const templates = screen.getByRole("radiogroup", { name: /Πρότυπο διαδικασίας/ });
    await userEvent.click(within(templates).getByRole("radio", { name: /^Χωρίς πρότυπο/ }));
    expect(screen.getByRole("button", { name: OPEN })).toBeEnabled();
    server.use(http.post(`${API}/matters`, async ({ request }) => {
      api.recorded.push({ method: "POST", path: "/matters", body: await request.json() });
      return HttpResponse.json({}, { status: 500 });
    }));
    await userEvent.click(screen.getByRole("button", { name: OPEN }));
    await waitFor(() => expect(api.count("POST", "/matters")).toBe(2));
    expect(api.bodies("POST", "/matters")[1]).not.toHaveProperty("templateId");
  });

  it("shows a refused template on the template field while the template is still offered", async () => {
    const api = await openForm();
    server.use(
      http.post(`${API}/matters`, async ({ request }) => {
        api.recorded.push({ method: "POST", path: "/matters", body: await request.json() });
        return problemWithFields([{ path: "templateId", code: "template.category-mismatch" }]);
      }),
    );
    await userEvent.click(category("Κληρονομικό"));
    await userEvent.type(titleField(), "αγρός Λαγκαδά");
    await userEvent.click(screen.getByRole("button", { name: OPEN }));
    const group = await screen.findByRole("radiogroup", { name: /Πρότυπο διαδικασίας/ });
    const field = group.closest("fieldset") as HTMLElement;
    await waitFor(() => expect(within(field).getByRole("alert")).toBeInTheDocument());
    expect(group).toHaveAttribute("aria-invalid", "true");
  });
});

describe("a practice without categories", () => {
  const copy = messages.newMatter.noCategories;
  const text = () => norm(document.body.textContent);

  async function openEmpty(user: "MT" | "NP") {
    installDemoApiW2({ user });
    installEmptyPractice();
    const rendered = await renderRouteW2("/matters/new");
    expect(rendered.found).toBe(true);
    await screen.findByText(copy.notice);
  }

  it("leaves the open button disabled and the category index out, and does not mention templates to choose", async () => {
    await openEmpty("MT");
    expect(screen.queryByRole("radiogroup", { name: /^Νομική κατηγορία/ })).toBeNull();
    expect(screen.queryByRole("radiogroup", { name: /Πρότυπο διαδικασίας/ })).toBeNull();
    expect(screen.getByRole("button", { name: OPEN })).toBeDisabled();
  });

  it("offers an administrator the link to Categories and nobody else a link under /settings", async () => {
    await openEmpty("MT");
    expect(await screen.findByRole("link", { name: copy.adminLink })).toHaveAttribute("href", "/settings/categories");
    expect(text()).not.toContain(copy.askAdmin);
  });

  it("tells anyone else to ask an administrator", async () => {
    await openEmpty("NP");
    await waitFor(() => expect(text()).toContain(copy.askAdmin));
    expect(screen.queryByRole("link", { name: copy.adminLink })).toBeNull();
    expect(within(main()).queryAllByRole("link").filter((link) => (link.getAttribute("href") ?? "").startsWith("/settings"))).toHaveLength(0);
  });

  it("keeps the error state when the categories fail to load, never the notice", async () => {
    installDemoApiW2({ user: "MT" });
    server.use(http.get(`${API}/categories`, () => problem(500, "internal")));
    await renderRouteW2("/matters/new");
    await screen.findByRole("button", { name: /^Δοκιμή ξανά$|^Δοκιμάστε ξανά$/ });
    expect(text()).not.toContain(copy.notice);
  });

  it("shows no notice for a practice that has categories", async () => {
    await openForm();
    expect(text()).not.toContain(copy.notice);
    expect(text()).not.toContain(copy.askAdmin);
  });
});
