// Builder tests of the new-client form: what each failure leaves on the screen and in the requests.
import { createElement } from "react";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { API, ids, problem } from "../../../test/fixtures/demo-api";
import { CLIENTS, type DemoClient } from "../../../test/fixtures/demo-data";
import { installDemoApiW2 } from "../../../test/fixtures/demo-api-w2";
import { within } from "../../../test/fixtures/dom";
import { nav, renderRouteW2 } from "../../../test/fixtures/route-w2";
import { renderWithProviders } from "../../../test/setup/render";
import { NewClientScreen } from "./NewClientScreen";
import { server } from "../../../test/setup/server";

vi.mock("next/navigation", async () => (await import("../../../test/fixtures/route")).navigationModule);

const NAME = "Ελπίδα Νικολαΐδου";

async function openForm(url = "/clients/new") {
  const api = installDemoApiW2();
  await renderRouteW2(url);
  const name = await screen.findByRole("textbox", { name: /^Ονοματεπώνυμο ή επωνυμία/ });
  return { api, name };
}

const save = () => screen.getByRole("button", { name: "Αποθήκευση" });

/** The client row the server wrote although its answer never arrived. */
function writtenRow(name: string): DemoClient {
  return { id: "c90", name, short: "Νικολαΐδου", type: "Φυσικό πρόσωπο", afm: "", city: "Βέροια", contact: "", phone: "", email: "", dropbox: "", since: "2026" };
}

describe("saving a new client", () => {
  it("sends one request for a double click and for a click followed by Enter", async () => {
    const { api, name } = await openForm();
    await userEvent.type(name, NAME);
    await userEvent.dblClick(save());
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(nav.history.length).toBeGreaterThan(0));
    expect(api.count("POST", "/clients")).toBe(1);
  });

  it("takes the name from the address and sends the Dropbox folder as it was edited", async () => {
    const { api, name } = await openForm(`/clients/new?name=${encodeURIComponent(NAME)}`);
    expect(name).toHaveValue(NAME);
    const dropbox = screen.getByRole("textbox", { name: /^Φάκελος Dropbox/ });
    await userEvent.clear(dropbox);
    await userEvent.type(dropbox, "Πελάτες/Άλλος");
    await userEvent.tab();
    await userEvent.click(save());
    await waitFor(() => expect(api.count("POST", "/clients")).toBe(1));
    expect(api.bodies("POST", "/clients")[0]).toMatchObject({ name: NAME, dropboxRef: "Πελάτες/Άλλος" });
  });

  it("asks for the duplicate hint once, after the pause, for a name of 4 or more characters", async () => {
    const { name } = await openForm();
    const asked: string[] = [];
    server.use(
      http.get(`${API}/clients/duplicates`, ({ request }) => {
        asked.push(new URL(request.url).searchParams.get("name") ?? "");
      }),
    );
    await userEvent.type(name, "Ραφ");
    await new Promise((resolve) => setTimeout(resolve, 450));
    expect(asked).toEqual([]);
    await userEvent.type(name, "αηλίδης");
    expect(asked).toEqual([]);
    await screen.findByText(/Υπάρχει ήδη:/);
    expect(asked).toEqual(["Ραφαηλίδης"]);
  });

  it("puts each field error the API names on its field, keeps everything typed and does not leave the form", async () => {
    const { name } = await openForm();
    server.use(
      http.post(`${API}/clients`, () =>
        HttpResponse.json(
          { type: "about:blank", title: "x", status: 400, code: "validation.failed", errors: [{ path: "city", code: "too_big" }] },
          { status: 400, headers: { "content-type": "application/problem+json" } },
        ),
      ),
    );
    await userEvent.type(name, NAME);
    await userEvent.type(screen.getByRole("textbox", { name: /^Πόλη/ }), "Βέροια");
    await userEvent.click(save());
    const city = screen.getByRole("textbox", { name: /^Πόλη/ });
    await waitFor(() => expect(city).toHaveAttribute("aria-invalid", "true"));
    expect(city).toHaveFocus();
    expect(name).toHaveValue(NAME);
    expect(nav.history).toEqual([]);
  });

  it("keeps the form and says why when the API refuses, until the person retries or dismisses it", async () => {
    const { api, name } = await openForm();
    server.use(http.post(`${API}/clients`, () => problem(403, "auth.forbidden")));
    await userEvent.type(name, NAME);
    await userEvent.click(save());
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Δεν έχετε δικαίωμα για αυτή την ενέργεια.");
    expect(name).toHaveValue(NAME);
    await userEvent.click(within(alert).getByRole("button", { name: "Κλείσιμο" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(api.count("POST", "/clients")).toBe(0);
    expect(nav.history).toEqual([]);
  });
});

describe("a save that nobody answered", () => {
  it("does not send it again by itself: it looks for the client, offers to open it, and saves again only on request", async () => {
    const { api, name } = await openForm();
    let posts = 0;
    server.use(
      http.post(`${API}/clients`, () => {
        posts += 1;
        if (posts === 1) {
          CLIENTS.push(writtenRow(NAME));
          return HttpResponse.error();
        }
        return undefined;
      }),
    );
    await userEvent.type(name, NAME);
    await userEvent.click(save());
    const panel = await screen.findByRole("alert");
    await waitFor(() => expect(within(panel).getByRole("link", { name: "Άνοιγμα καρτέλας" })).toHaveAttribute("href", `/clients/${ids.client("c90")}`));
    expect(posts).toBe(1);
    expect(name).toHaveValue(NAME);
    expect(nav.history).toEqual([]);

    await userEvent.click(within(panel).getByRole("button", { name: "Αποθήκευση ξανά" }));
    await waitFor(() => expect(nav.history).toHaveLength(1));
    expect(posts).toBe(2);
    expect(api.count("POST", "/clients")).toBe(1);
  });

  it("says so when no client with that name exists, and keeps the form", async () => {
    const { name } = await openForm();
    server.use(http.post(`${API}/clients`, () => problem(500, "internal")));
    await userEvent.type(name, NAME);
    await userEvent.click(save());
    const panel = await screen.findByRole("alert");
    await within(panel).findByText("Δεν βρέθηκε πελάτης με αυτό το όνομα.");
    expect(within(panel).queryByRole("link")).toBeNull();
    expect(name).toHaveValue(NAME);
    expect(save()).toBeEnabled();
  });
});

describe("a second lookup while the form is open", () => {
  const nameField = () => screen.getByRole("textbox", { name: /^Ονοματεπώνυμο ή επωνυμία/ });

  it("takes the new name from the address while the field is empty or still holds the previous one", () => {
    installDemoApiW2();
    const view = renderWithProviders(createElement(NewClientScreen, { initialName: "Πρώτος" }));
    expect(nameField()).toHaveValue("Πρώτος");
    view.rerender(createElement(NewClientScreen, { initialName: "Δεύτερος" }));
    expect(nameField()).toHaveValue("Δεύτερος");
    view.rerender(createElement(NewClientScreen));
    expect(nameField()).toHaveValue("");
    view.rerender(createElement(NewClientScreen, { initialName: "Τρίτος" }));
    expect(nameField()).toHaveValue("Τρίτος");
  });

  it("keeps what the person typed over the name of the address", async () => {
    installDemoApiW2();
    const view = renderWithProviders(createElement(NewClientScreen, { initialName: "Πρώτος" }));
    await userEvent.type(nameField(), " Γραμμένος");
    await userEvent.type(screen.getByRole("textbox", { name: /^Πόλη/ }), "Βέροια");
    view.rerender(createElement(NewClientScreen, { initialName: "Δεύτερος" }));
    expect(nameField()).toHaveValue("Πρώτος Γραμμένος");
    expect(screen.getByRole("textbox", { name: /^Πόλη/ })).toHaveValue("Βέροια");
  });
});

describe("a success whose answer cannot be read", () => {
  it("is not offered as a direct retry: the form checks whether the client exists first", async () => {
    const { name } = await openForm();
    server.use(http.post(`${API}/clients`, () => new HttpResponse("not json", { status: 201 })));
    await userEvent.type(name, NAME);
    await userEvent.click(save());
    const panel = await screen.findByRole("alert");
    await within(panel).findByText("Δεν βρέθηκε πελάτης με αυτό το όνομα.");
    expect(within(panel).getByRole("button", { name: "Αποθήκευση ξανά" })).toBeInTheDocument();
    expect(within(panel).queryByRole("button", { name: "Δοκιμάστε ξανά" })).toBeNull();
  });
});
