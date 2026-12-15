// Builder tests of the client edit dialog: what is sent, what stays after a failure, and what the card shows afterwards.
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http } from "msw";
import { describe, expect, it, vi } from "vitest";
import { API, ids, problem } from "../../../../test/fixtures/demo-api";
import { installDemoApiW2 } from "../../../../test/fixtures/demo-api-w2";
import { main, norm, within } from "../../../../test/fixtures/dom";
import { renderRouteW2 } from "../../../../test/fixtures/route-w2";
import { server } from "../../../../test/setup/server";

vi.mock("next/navigation", async () => (await import("../../../../test/fixtures/route")).navigationModule);

const KEY = "c8";

async function openDialog() {
  const api = installDemoApiW2();
  const id = ids.client(KEY);
  await renderRouteW2(`/clients/${id}`);
  await screen.findByRole("heading", { level: 1, name: "ΑΡΓΩ Ξενοδοχειακή Μ.Ε.Π.Ε." });
  await userEvent.click(await screen.findByRole("button", { name: "Επεξεργασία στοιχείων" }));
  const dialog = await screen.findByRole("dialog", { name: "Επεξεργασία στοιχείων" });
  return { api, id, dialog };
}

describe("editing a client", () => {
  it("sends nothing when nothing changed and closes", async () => {
    const { api, id, dialog } = await openDialog();
    await userEvent.click(within(dialog).getByRole("button", { name: "Αποθήκευση" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.count("PATCH", `/clients/${id}`)).toBe(0);
  });

  it("clears an emptied field with null and sends nothing else", async () => {
    const { api, id, dialog } = await openDialog();
    await userEvent.clear(within(dialog).getByRole("textbox", { name: /^Email/ }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Αποθήκευση" }));
    await waitFor(() => expect(api.count("PATCH", `/clients/${id}`)).toBe(1));
    expect(api.bodies("PATCH", `/clients/${id}`)[0]).toEqual({ email: null });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("saves with Enter from a field, once, and shows the new name on the card", async () => {
    const { api, id, dialog } = await openDialog();
    const name = within(dialog).getByRole("textbox", { name: /^Ονοματεπώνυμο ή επωνυμία/ });
    await userEvent.clear(name);
    await userEvent.type(name, "ΑΡΓΩ Τουριστική Μ.Ε.Π.Ε.{Enter}{Enter}");
    await waitFor(() => expect(api.count("PATCH", `/clients/${id}`)).toBe(1));
    await screen.findByRole("heading", { level: 1, name: "ΑΡΓΩ Τουριστική Μ.Ε.Π.Ε." });
    expect(norm(main().textContent)).not.toContain("ΑΡΓΩ Ξενοδοχειακή");
  });

  it("keeps the dialog with every field as typed when the save fails, until retry or dismissal", async () => {
    const { id, dialog } = await openDialog();
    let failing = true;
    server.use(http.patch(`${API}/clients/${id}`, () => (failing ? problem(500, "internal") : undefined)));
    const phone = within(dialog).getByRole("textbox", { name: /^Τηλέφωνο/ });
    await userEvent.clear(phone);
    await userEvent.type(phone, "23990 41 777");
    await userEvent.click(within(dialog).getByRole("button", { name: "Αποθήκευση" }));
    const alert = await within(dialog).findByRole("alert");
    expect(alert.textContent).toContain("Παρουσιάστηκε σφάλμα στον διακομιστή.");
    expect(phone).toHaveValue("23990 41 777");
    expect(screen.getByRole("dialog")).toBe(dialog);

    failing = false;
    await userEvent.click(within(alert).getByRole("button", { name: "Δοκιμάστε ξανά" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(norm(main().textContent)).toContain("23990 41 777"));
  });
});
