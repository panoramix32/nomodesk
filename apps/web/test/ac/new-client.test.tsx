// Wave 2 acceptance, Νέος πελάτης and the editing of a client. Component level: /clients/new and a client card are
// rendered by their route path inside the signed-in layout with the demo seed and the wave 2 writes served by MSW.
// Saving navigates, so a test reads the navigation the page asked for and renders the next screen with what the API now holds.
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ids } from "../fixtures/demo-api";
import { installDemoApiW2 } from "../fixtures/demo-api-w2";
import { errorTextOf, main, norm, within } from "../fixtures/dom";
import { nav, renderRouteW2 } from "../fixtures/route-w2";
import { GREEK_LETTERS, usePinnedBrowserClock } from "../fixtures/w2-dom";

vi.mock("next/navigation", async () => (await import("../fixtures/route")).navigationModule);

const NAME = /^Ονοματεπώνυμο ή επωνυμία/;
const nameField = () => screen.findByRole("textbox", { name: NAME });
const saveButton = () => screen.getByRole("button", { name: "Αποθήκευση" });

async function openNewClient(url = "/clients/new") {
  const api = installDemoApiW2();
  const rendered = await renderRouteW2(url);
  expect(rendered.found, "a page exists at /clients/new").toBe(true);
  const name = await nameField();
  return { api, name, rendered: rendered as Extract<Awaited<ReturnType<typeof renderRouteW2>>, { found: true }> };
}

describe("Νέος πελάτης", () => {
  usePinnedBrowserClock();

  it("AC-NEWC-1: with focus in the name field and 'Φυσικό πρόσωπο' preselected, entering only the name and pressing 'Αποθήκευση' opens her card with 'Νέος πελάτης, χωρίς φάκελο ακόμη.' and a 'Νέος φάκελος' button", async () => {
    const { api, name, rendered } = await openNewClient();
    expect(name).toHaveFocus();
    expect(screen.getByRole("radio", { name: "Φυσικό πρόσωπο" })).toBeChecked();

    await userEvent.type(name, "Ελπίδα Νικολαΐδου");
    await userEvent.click(saveButton());
    await waitFor(() => expect(api.count("POST", "/clients")).toBe(1));
    expect(api.bodies("POST", "/clients")[0]).toMatchObject({ name: "Ελπίδα Νικολαΐδου", type: "natural" });
    const created = api.created.clients[0];
    expect(created, "the API stored the client").toBeDefined();
    const id = ids.client((created as { id: string }).id);
    await waitFor(() => expect(nav.history.at(-1)).toBe(`/clients/${id}`));

    rendered.unmount();
    const card = await renderRouteW2(`/clients/${id}`);
    expect(card.found, "a page exists at /clients/<id>").toBe(true);
    await screen.findByRole("heading", { level: 1, name: "Ελπίδα Νικολαΐδου" });
    expect(await screen.findByText(/Νέος πελάτης, χωρίς φάκελο ακόμη\./)).toBeInTheDocument();
    const links = within(main()).getAllByRole("link", { name: "Νέος φάκελος" });
    expect(links.some((link) => link.getAttribute("href") === `/matters/new?clientId=${id}`)).toBe(true);
  });

  it("AC-NEWC-2: submitting an empty name, ΑΦΜ '12345' and email 'abc' saves nothing, gives each of the three fields its own Greek error with aria-invalid, and puts focus in the name field", async () => {
    const { api, name } = await openNewClient();
    const taxId = screen.getByRole("textbox", { name: /^ΑΦΜ/ });
    const email = screen.getByRole("textbox", { name: /^Email/ });
    await userEvent.type(taxId, "12345");
    await userEvent.type(email, "abc");
    await userEvent.click(saveButton());

    await waitFor(() => expect(name).toHaveAttribute("aria-invalid", "true"));
    expect(taxId).toHaveAttribute("aria-invalid", "true");
    expect(email).toHaveAttribute("aria-invalid", "true");
    const messages = [name, taxId, email].map((field) => errorTextOf(field));
    for (const message of messages) expect(message).toMatch(GREEK_LETTERS);
    expect(new Set(messages).size, "each field has its own message").toBe(3);
    expect(name).toHaveFocus();
    expect(api.count("POST", "/clients")).toBe(0);
  });

  it("AC-NEWC-3: typing 'Ραφαηλίδης Κων' shows 'Υπάρχει ήδη: Κωνσταντίνος Ραφαηλίδης' with a link to his card and the form can still be saved", async () => {
    const { name } = await openNewClient();
    await userEvent.type(name, "Ραφαηλίδης Κων");

    const hint = await screen.findByText(/Υπάρχει ήδη:/);
    const link = within(hint.parentElement as HTMLElement).getByRole("link", { name: "Κωνσταντίνος Ραφαηλίδης" });
    expect(link).toHaveAttribute("href", `/clients/${ids.client("c2")}`);
    expect(norm(hint.textContent)).toContain("Υπάρχει ήδη:");
    expect(saveButton()).toBeEnabled();
    expect(screen.getByRole("button", { name: "Αποθήκευση και νέος φάκελος" })).toBeEnabled();
  });

  it("AC-NEWC-4: 'Αποθήκευση και νέος φάκελος' saves the client and opens Νέος φάκελος with that client preselected", async () => {
    const { api, name, rendered } = await openNewClient();
    await userEvent.type(name, "Ελπίδα Νικολαΐδου");
    await userEvent.click(screen.getByRole("button", { name: "Αποθήκευση και νέος φάκελος" }));
    await waitFor(() => expect(api.count("POST", "/clients")).toBe(1));
    const id = ids.client((api.created.clients[0] as { id: string }).id);
    await waitFor(() => expect(nav.history.at(-1)).toBe(`/matters/new?clientId=${id}`));

    rendered.unmount();
    const next = await renderRouteW2(`/matters/new?clientId=${id}`);
    expect(next.found, "a page exists at /matters/new").toBe(true);
    expect(await screen.findByRole("combobox", { name: /^Πελάτης/ })).toHaveDisplayValue("Ελπίδα Νικολαΐδου");
  });

  it("AC-NEWC-5: entering the name 'Ελπίδα Νικολαΐδου' and leaving the field proposes 'Πελάτες/Νικολαΐδου Ε' in the Dropbox field, which stays editable", async () => {
    const { name } = await openNewClient();
    const dropbox = screen.getByRole("textbox", { name: /^Φάκελος Dropbox/ });
    expect(dropbox).toHaveValue("");
    await userEvent.type(name, "Ελπίδα Νικολαΐδου");
    await userEvent.tab();

    await waitFor(() => expect(dropbox).toHaveValue("Πελάτες/Νικολαΐδου Ε"));
    expect(dropbox).toBeEnabled();
    expect(dropbox).not.toHaveAttribute("readonly");
    await userEvent.type(dropbox, "/2026");
    expect(dropbox).toHaveValue("Πελάτες/Νικολαΐδου Ε/2026");
  });
});

describe("editing a client", () => {
  usePinnedBrowserClock();

  it("AC-NEWC-6: on the card of ΑΡΓΩ 'Επεξεργασία στοιχείων' changes the phone, the card and the API hold the new number, and the same form rejects an ΑΦΜ of 8 digits", async () => {
    const api = installDemoApiW2();
    const id = ids.client("c8");
    const rendered = await renderRouteW2(`/clients/${id}`);
    expect(rendered.found, "a page exists at /clients/<id>").toBe(true);
    await screen.findByRole("heading", { level: 1, name: "ΑΡΓΩ Ξενοδοχειακή Μ.Ε.Π.Ε." });

    await userEvent.click(await screen.findByRole("button", { name: "Επεξεργασία στοιχείων" }));
    const phone = await screen.findByRole("textbox", { name: /^Τηλέφωνο/ });
    await userEvent.clear(phone);
    await userEvent.type(phone, "23990 41 777");
    await userEvent.click(saveButton());

    await waitFor(() => expect(api.count("PATCH", `/clients/${id}`)).toBe(1));
    expect(api.bodies("PATCH", `/clients/${id}`)[0]).toMatchObject({ phone: "23990 41 777" });
    await waitFor(() => expect(norm(main().textContent)).toContain("23990 41 777"));
    expect(norm(main().textContent)).not.toContain("23990 41 200");

    await userEvent.click(await screen.findByRole("button", { name: "Επεξεργασία στοιχείων" }));
    const taxId = await screen.findByRole("textbox", { name: /^ΑΦΜ/ });
    await userEvent.clear(taxId);
    await userEvent.type(taxId, "12345678");
    await userEvent.click(saveButton());
    await waitFor(() => expect(taxId).toHaveAttribute("aria-invalid", "true"));
    expect(errorTextOf(taxId)).toMatch(GREEK_LETTERS);
    expect(api.count("PATCH", `/clients/${id}`)).toBe(1);
  });
});
