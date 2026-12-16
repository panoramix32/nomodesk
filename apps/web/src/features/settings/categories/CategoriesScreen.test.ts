// Builder tests of the categories section: what each state and each failure leaves on the screen and in the requests.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { API, categoriesResponse, ids } from "../../../../test/fixtures/demo-api";
import { installAdminApi } from "../../../../test/fixtures/demo-api-w3-admin";
import { renderRouteW3 } from "../../../../test/fixtures/route-w3-admin";
import { server } from "../../../../test/setup/server";

vi.mock("next/navigation", async () => (await import("../../../../test/fixtures/route")).navigationModule);

/** Mounts the section and waits until the signed-in frame (not the loading page) is on screen. */
async function open(user: "MT" | "NP" = "MT") {
  const api = installAdminApi({ user });
  const rendered = await renderRouteW3("/settings/categories");
  expect(rendered.found).toBe(true);
  await screen.findByRole("link", { name: "Πρότυπα" });
  await screen.findAllByText("Ενοχικό");
  return api;
}

const addButton = () => screen.findByRole("button", { name: /^Νέα κατηγορία/ });

async function fillAdd(name: string, group: string) {
  await userEvent.click(await addButton());
  const field = await screen.findByLabelText(/^Όνομα/);
  await userEvent.type(field, name);
  await userEvent.type(screen.getByLabelText(/^Ομάδα/), group);
  return field;
}

const submit = () => userEvent.click(screen.getByRole("button", { name: /^Προσθήκη κατηγορίας/ }));

describe("the categories section", () => {
  it("draws no admin control until the role is known, then shows them to an administrator", async () => {
    installAdminApi();
    await renderRouteW3("/settings/categories");
    expect(screen.queryByRole("button", { name: /^Νέα κατηγορία/ })).toBeNull();
    expect(screen.queryAllByRole("button", { name: /^Μετονομασία/ })).toHaveLength(0);
    expect(await addButton()).toBeInTheDocument();
    expect(await screen.findAllByRole("button", { name: /^Μετονομασία/ })).toHaveLength(13);
  });

  it("does not say the taxonomy comes ready in a practice without categories, and keeps that sentence otherwise", async () => {
    await open();
    expect(screen.getByText(/Η ταξινόμηση έρχεται έτοιμη/)).toBeInTheDocument();
    cleanup();
    installAdminApi();
    server.use(http.get(`${API}/categories`, () => HttpResponse.json({ categories: [] })));
    await renderRouteW3("/settings/categories");
    expect(await screen.findByText(/Το γραφείο δεν έχει ακόμη καμία/)).toBeInTheDocument();
    expect(screen.queryByText(/ταξινόμηση έρχεται έτοιμη/)).toBeNull();
  });

  it("marks the current link, offers the access log to an administrator only, and tells a colleague the list is read-only", async () => {
    await open();
    expect(screen.getByRole("link", { name: "Κατηγορίες" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Πρότυπα" })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("link", { name: "Καταγραφή πρόσβασης" })).toBeInTheDocument();
    expect(screen.queryByRole("tab")).toBeNull();
  });

  it("shows a colleague the list with a read-only note and no control", async () => {
    await open("NP");
    expect(await screen.findByText(/οι διαχειριστές του γραφείου/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Νέα κατηγορία/ })).toBeNull();
    expect(screen.queryAllByRole("button", { name: /^(Μετονομασία|Αρχειοθέτηση)/ })).toHaveLength(0);
    expect(screen.queryByRole("link", { name: "Καταγραφή πρόσβασης" })).toBeNull();
  });

  it("sends one request for a double click", async () => {
    const api = await open();
    await fillAdd("Ναυτικό", "Εμπορικό");
    await userEvent.dblClick(screen.getByRole("button", { name: /^Προσθήκη κατηγορίας/ }));
    await waitFor(() => expect(screen.queryByLabelText(/^Όνομα/)).toBeNull());
    expect(api.count("POST", "/categories")).toBe(1);
  });

  it("takes the controls away after a refusal of the role, once the role is read again", async () => {
    const api = await open();
    await fillAdd("Ναυτικό", "Εμπορικό");
    api.setUser("NP");
    await submit();
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Νέα κατηγορία/ })).toBeNull());
    expect(api.count("POST", "/categories")).toBe(1);
    expect(screen.queryByLabelText(/^Όνομα/)).toBeNull();
    expect(await screen.findByText(/οι διαχειριστές του γραφείου/)).toBeInTheDocument();
    expect(screen.getAllByText("Ενοχικό")).not.toHaveLength(0);
  });

  it("marks the name field of a refused empty name without a request", async () => {
    const api = await open();
    await userEvent.click(await addButton());
    await userEvent.type(await screen.findByLabelText(/^Ομάδα/), "Εμπορικό");
    await submit();
    const name = screen.getByLabelText(/^Όνομα/);
    expect(name).toHaveAttribute("aria-invalid", "true");
    expect(name).toHaveFocus();
    expect(api.count("POST", "/categories")).toBe(0);
  });

  it("does not repeat a create nobody answered: it reads the list, says what it found and waits for an explicit retry", async () => {
    await open();
    let posts = 0;
    server.use(
      http.post(
        `${API}/categories`,
        () => {
          posts += 1;
          return HttpResponse.error();
        },
        { once: true },
      ),
    );
    await fillAdd("Ναυτικό", "Εμπορικό");
    await submit();
    const alert = await screen.findByRole("alert");
    await waitFor(() => expect(alert).toHaveTextContent("δεν αποθηκεύτηκε."));
    expect(posts).toBe(1);
    expect(screen.getByLabelText(/^Όνομα/)).toHaveValue("Ναυτικό");

    const again = within(alert).getByRole("button", { name: /^Προσθήκη ξανά/ });
    await userEvent.click(again);
    await waitFor(() => expect(screen.queryByLabelText(/^Όνομα/)).toBeNull());
  });

  it("renames in a dialog with the field and its button together, sends only the name and keeps the typed text on a duplicate", async () => {
    const api = await open();
    await userEvent.click(screen.getByRole("button", { name: "Μετονομασία: Εμπράγματο" }));
    const dialog = await screen.findByRole("dialog");
    const field = within(dialog).getByLabelText(/^Όνομα/);
    await userEvent.clear(field);
    await userEvent.type(field, "Ενοχικό");
    await userEvent.click(within(dialog).getByRole("button", { name: "Αποθήκευση" }));
    await waitFor(() => expect(field).toHaveAttribute("aria-invalid", "true"));
    expect(field).toHaveValue("Ενοχικό");
    expect(within(dialog).getByText(/Υπάρχει ήδη κατηγορία/)).toBeInTheDocument();

    await userEvent.clear(field);
    await userEvent.type(field, "Εμπράγματα δικαιώματα");
    await userEvent.click(within(dialog).getByRole("button", { name: "Αποθήκευση" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const patches = api.bodies("PATCH", /^\/categories\//);
    expect(patches.at(-1)).toEqual({ name: "Εμπράγματα δικαιώματα" });
  });

  it("asks before archiving, says what it means, then drops the category from the list", async () => {
    const api = await open();
    await userEvent.click(screen.getByRole("button", { name: "Αρχειοθέτηση: Οικογενειακό" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("διατηρούν");
    expect(dialog).toHaveTextContent("δεν θα μπορούν να την επιλέξουν");
    expect(api.count("PATCH", /^\/categories\//)).toBe(0);
    await userEvent.click(within(dialog).getByRole("button", { name: "Αρχειοθέτηση" }));
    await waitFor(() => expect(screen.queryByText("Οικογενειακό")).toBeNull());
    expect(api.bodies("PATCH", /^\/categories\//)[0]).toEqual({ archived: true });
    expect(ids.category("oik")).toBeTruthy();
  });

  it("keeps the archive dialog open with the failure, a retry and a dismiss when the server faults", async () => {
    await open();
    server.use(http.patch(`${API}/categories/:id`, () => HttpResponse.json({ code: "internal" }, { status: 500 })));
    await userEvent.click(screen.getByRole("button", { name: "Αρχειοθέτηση: Οικογενειακό" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Αρχειοθέτηση" }));
    const alert = await within(dialog).findByRole("alert");
    expect(within(alert).getByRole("button", { name: "Δοκιμάστε ξανά" })).toBeInTheDocument();
    await userEvent.click(within(alert).getByRole("button", { name: "Κλείσιμο" }));
    expect(within(dialog).queryByRole("alert")).toBeNull();
    expect(screen.getAllByText("Οικογενειακό")).not.toHaveLength(0);
  });

  describe("the counts of a row", () => {
    const withCount = (count: number) =>
      server.use(
        http.get(`${API}/categories`, () =>
          HttpResponse.json({ categories: categoriesResponse().categories.map((category) => ({ ...category, matterCount: count })) }),
        ),
      );

    it("writes a count of a thousand with the Greek separator in the one line of the row, and does so for a colleague too", async () => {
      installAdminApi({ user: "NP" });
      withCount(1000);
      await renderRouteW3("/settings/categories");
      const lines = await screen.findAllByText(/^1\.000 φάκελοι · /);
      expect(lines).toHaveLength(13);
      expect(lines[0]?.tagName).toBe("SPAN");
      expect(lines[0]?.className).toContain("set-counts");
    });

    it("keeps the matter count alone on the row when the template list fails", async () => {
      installAdminApi();
      withCount(4);
      server.use(http.get(`${API}/templates`, () => HttpResponse.json({ code: "internal" }, { status: 500 })));
      await renderRouteW3("/settings/categories");
      const lines = await screen.findAllByText("4 φάκελοι");
      expect(lines).toHaveLength(13);
      expect(screen.queryAllByText(/φάκελοι · /)).toHaveLength(0);
    });

    it("says 0 φάκελοι for a category without matters", async () => {
      installAdminApi();
      withCount(0);
      await renderRouteW3("/settings/categories");
      expect((await screen.findAllByText(/^0 φάκελοι · /)).length).toBeGreaterThan(0);
    });
  });
});
