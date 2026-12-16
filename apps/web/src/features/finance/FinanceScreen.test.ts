// The finance screen beyond its acceptance tests: the guards around writes of money, the admin-only controls and the empty practice.
// The mocked API is the office fixture; a failure is put in front of one request with `server.use`.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { API, ids } from "../../../test/fixtures/demo-api";
import { installOfficeApi } from "../../../test/fixtures/demo-api-w3-office";
import { TODAY } from "../../../test/fixtures/demo-data";
import { renderWithProviders } from "../../../test/setup/render";
import { server } from "../../../test/setup/server";
import { FinanceScreen } from "./FinanceScreen";

vi.mock("next/navigation", async () => (await import("../../../test/fixtures/route")).navigationModule);

const problem = (status: number, code: string, errors?: { path: string; code: string }[]) =>
  HttpResponse.json({ type: "about:blank", title: "x", status, code, requestId: "req-7", ...(errors ? { errors } : {}) }, { status });

async function open(user?: string) {
  const api = installOfficeApi(user ? { user } : {});
  renderWithProviders(createElement(FinanceScreen));
  await screen.findByRole("table", { name: "Καταγεγραμμένα τιμολόγια" });
  return api;
}

async function fillInvoice(number: string, net: string) {
  await userEvent.click(screen.getByRole("button", { name: "Καταγραφή τιμολογίου" }));
  const client = await screen.findByRole("combobox", { name: /^Πελάτης/ });
  await userEvent.selectOptions(client, within(client).getByRole("option", { name: /Ραφαηλίδης/ }));
  const numberField = screen.getByRole("textbox", { name: /^Αριθμός/ });
  await userEvent.clear(numberField);
  await userEvent.type(numberField, number);
  const netField = screen.getByRole("textbox", { name: /^Καθαρό/ });
  await userEvent.clear(netField);
  await userEvent.type(netField, net);
  await waitFor(() => expect(screen.getByRole("textbox", { name: /^Ημ\/νία/ })).toHaveValue("14/12/2026"));
  return { numberField, netField, submit: () => screen.getByRole("button", { name: "Καταγραφή" }) };
}

const post = (body: object) =>
  fetch(`${API}/invoices`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("the billable ledger", () => {
  it("lists the clients in the order of the names it shows", async () => {
    await open();
    const table = screen.getByRole("table", { name: "Χρεώσιμος χρόνος ανά πελάτη και μήνα" });
    const shown = within(table)
      .getAllByRole("rowheader")
      .map((cell) => cell.textContent ?? "")
      .filter((text) => text !== "Σύνολο");
    expect(shown.length).toBeGreaterThan(3);
    expect(shown).toEqual([...shown].sort((a, b) => a.localeCompare(b, "el")));
  });
});

describe("recording an invoice", () => {
  it("checks the list and does not send again when the answer was lost but the invoice was stored", async () => {
    const api = await open();
    const form = await fillInvoice("Α-0500", "1.200,00");
    // The write reaches the API (here: directly), the answer to the screen's own request is lost.
    await post({ clientId: ids.client("c2"), externalNumber: "Α-0500", issuedOn: TODAY, netCents: 120_000 });
    server.use(http.post(`${API}/invoices`, () => HttpResponse.error(), { once: true }));
    await userEvent.click(form.submit());

    const alert = await screen.findByRole("alert");
    await waitFor(() => expect(alert).toHaveTextContent("έχει ήδη καταγραφεί"));
    expect(alert).toHaveTextContent("Α-0500");
    expect(api.count("POST", "/invoices")).toBe(1);
    expect(within(alert).queryByRole("button", { name: "Δοκιμάστε ξανά" })).toBeNull();
    expect(screen.getByRole("button", { name: "Καταγραφή" })).toBeDisabled();
    await waitFor(() => expect(screen.getAllByRole("row").some((row) => row.textContent?.includes("Α-0500"))).toBe(true));
  });

  it("keeps the typed text and sends a second request only when the person asks, after the list shows no such invoice", async () => {
    const api = await open();
    const form = await fillInvoice("Α-0501", "800");
    server.use(http.post(`${API}/invoices`, () => problem(503, "internal"), { once: true }));
    await userEvent.click(form.submit());

    const alert = await screen.findByRole("alert");
    await waitFor(() => expect(alert).toHaveTextContent("δεν υπάρχει στη λίστα"));
    expect(form.numberField).toHaveValue("Α-0501");
    expect(form.netField).toHaveValue("800");
    expect(api.count("POST", "/invoices")).toBe(0);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(api.count("POST", "/invoices")).toBe(0);

    await userEvent.click(within(alert).getByRole("button", { name: "Δοκιμάστε ξανά" }));
    await waitFor(() => expect(api.count("POST", "/invoices")).toBe(1));
    expect(api.bodies("POST", "/invoices")[0]).toMatchObject({ externalNumber: "Α-0501", netCents: 80_000 });
  });

  it("sends nothing and offers only a new check when the list cannot be read after a lost answer", async () => {
    const api = await open();
    const form = await fillInvoice("Α-0502", "800");
    server.use(
      http.post(`${API}/invoices`, () => HttpResponse.error(), { once: true }),
      http.get(`${API}/invoices`, () => HttpResponse.error(), { once: true }),
    );
    await userEvent.click(form.submit());

    const alert = await screen.findByRole("alert");
    await waitFor(() => expect(alert).toHaveTextContent("Δεν ήταν δυνατός ο έλεγχος"));
    expect(within(alert).queryByRole("button", { name: "Δοκιμάστε ξανά" })).toBeNull();
    expect(screen.getByRole("button", { name: "Καταγραφή" })).toBeDisabled();
    await userEvent.click(within(alert).getByRole("button", { name: "Έλεγχος ξανά" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("δεν υπάρχει στη λίστα"));
    expect(api.count("POST", "/invoices")).toBe(0);
  });

  it("sends one request for a double press", async () => {
    const api = await open();
    const form = await fillInvoice("Α-0503", "800");
    await userEvent.dblClick(form.submit());
    await waitFor(() => expect(screen.queryByRole("form", { name: "Καταγραφή τιμολογίου" })).toBeNull());
    expect(api.count("POST", "/invoices")).toBe(1);
  });

  it("shows a refusal as a persistent alert with retry and dismiss, and keeps the typed text", async () => {
    await open();
    const form = await fillInvoice("Α-0504", "800");
    server.use(http.post(`${API}/invoices`, () => problem(403, "auth.forbidden"), { once: true }));
    await userEvent.click(form.submit());

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Δεν έχετε δικαίωμα");
    expect(alert).toHaveTextContent("req-7");
    expect(within(alert).getByRole("button", { name: "Δοκιμάστε ξανά" })).toBeVisible();
    await userEvent.click(within(alert).getByRole("button", { name: "Κλείσιμο ειδοποίησης" }));
    expect(screen.queryByText(/Δεν έχετε δικαίωμα/)).toBeNull();
    expect(form.numberField).toHaveValue("Α-0504");
  });

  it("puts a field error of the API on its own field in Greek", async () => {
    await open();
    const form = await fillInvoice("Α-0505", "800");
    server.use(
      http.post(`${API}/invoices`, () => problem(400, "validation.failed", [{ path: "netCents", code: "amount.too-large" }]), { once: true }),
    );
    await userEvent.click(form.submit());
    await waitFor(() => expect(form.netField).toHaveAttribute("aria-invalid", "true"));
    const described = form.netField.getAttribute("aria-describedby") ?? "";
    expect(described.split(" ").map((id) => document.getElementById(id)?.textContent ?? "").join(" ")).toContain("πολύ μεγάλο");
    expect(form.netField).toHaveValue("800");
    expect(screen.queryByRole("alert", { name: "" })).not.toBeNull();
  });

  it("puts a duplicate number on the number field", async () => {
    await open();
    const form = await fillInvoice("Α-0407", "800");
    await userEvent.click(form.submit());
    await waitFor(() => expect(form.numberField).toHaveAttribute("aria-invalid", "true"));
    expect(form.numberField).toHaveValue("Α-0407");
  });

  it("shows the gross of the typed net below the field, from the shared rule", async () => {
    await open();
    await fillInvoice("Α-0506", "1.200,00");
    expect(screen.getByText("Με ΦΠΑ 24 %: 1.488,00 €")).toBeVisible();
  });
});

const describedText = (field: HTMLElement): string =>
  (field.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ");

describe("the amount as it was read", () => {
  it.each([
    ["1.500", "Διαβάζεται ως 1.500,00 €"],
    ["1,50", "Διαβάζεται ως 1,50 €"],
    ["1.200,00", "Διαβάζεται ως 1.200,00 €"],
  ])("says that the net %j is read as the amount it is, tied to the field", async (typed, echo) => {
    await open();
    const form = await fillInvoice("Α-0600", typed);
    expect(describedText(form.netField)).toContain(echo);
    expect(describedText(form.netField)).toContain("Με ΦΠΑ 24 %");
  });

  it("shows no reading while the net text does not parse and shows it again when it does", async () => {
    await open();
    const form = await fillInvoice("Α-0601", "abc");
    expect(describedText(form.netField)).not.toContain("Διαβάζεται");
    await userEvent.clear(form.netField);
    await userEvent.type(form.netField, "12,5");
    expect(describedText(form.netField)).toContain("Διαβάζεται ως 12,50 €");
  });

  it("says how the receipt amount is read", async () => {
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Καταγραφή είσπραξης: Α-0407" }));
    const amount = await screen.findByRole("textbox", { name: /^Ποσό/ });
    expect(describedText(amount)).toContain("Διαβάζεται ως 992,00 €");
    await userEvent.clear(amount);
    await userEvent.type(amount, "1.500");
    expect(describedText(amount)).toContain("Διαβάζεται ως 1.500,00 €");
    await userEvent.clear(amount);
    await userEvent.type(amount, "1,50");
    expect(describedText(amount)).toContain("Διαβάζεται ως 1,50 €");
  });
});

describe("the list of clients in the form", () => {
  it("says so with a retry when the list does not load, and fills the select after the retry", async () => {
    installOfficeApi();
    server.use(http.get(`${API}/clients`, () => problem(500, "internal"), { once: true }));
    renderWithProviders(createElement(FinanceScreen));
    await screen.findByRole("table", { name: "Καταγεγραμμένα τιμολόγια" });
    await userEvent.click(screen.getByRole("button", { name: "Καταγραφή τιμολογίου" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Η λίστα των πελατών δεν φορτώθηκε.");
    await userEvent.click(within(alert).getByRole("button", { name: "Δοκιμάστε ξανά" }));
    const client = await screen.findByRole("combobox", { name: /^Πελάτης/ });
    await waitFor(() => expect(within(client).getByRole("option", { name: /Ραφαηλίδης/ })).toBeInTheDocument());
    expect(screen.queryByText("Η λίστα των πελατών δεν φορτώθηκε.")).toBeNull();
  });
});

describe("recording a receipt", () => {
  const openReceipt = async (number: string) => {
    const button = screen.getByRole("button", { name: `Καταγραφή είσπραξης: ${number}` });
    await userEvent.click(button);
    return { amount: await screen.findByRole("textbox", { name: /^Ποσό/ }), dialog: screen.getByRole("dialog") };
  };

  it("starts with the open balance and refuses an amount above it on the amount field", async () => {
    const api = await open();
    const { amount, dialog } = await openReceipt("Α-0407");
    expect(amount).toHaveValue("992,00");
    await userEvent.clear(amount);
    await userEvent.type(amount, "1.000,00");
    await userEvent.click(within(dialog).getByRole("button", { name: /^Καταγραφή/ }));
    await waitFor(() => expect(amount).toHaveAttribute("aria-invalid", "true"));
    expect(amount).toHaveValue("1.000,00");
    expect(api.count("POST", `/invoices/${api.invoices().find((i) => i.externalNumber === "Α-0407")?.id}/payments`)).toBe(1);
  });

  it("checks the invoice and does not send again when the answer was lost but the receipt was stored", async () => {
    const api = await open();
    const invoice = api.invoices().find((i) => i.externalNumber === "Α-0407")!;
    const { dialog } = await openReceipt("Α-0407");
    await fetch(`${API}/invoices/${invoice.id}/payments`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ receivedOn: TODAY, amountCents: 99_200 }),
    });
    server.use(http.post(`${API}/invoices/${invoice.id}/payments`, () => HttpResponse.error(), { once: true }));
    await userEvent.click(within(dialog).getByRole("button", { name: /^Καταγραφή/ }));

    await waitFor(() => expect(within(dialog).getByRole("alert")).toHaveTextContent("Βρέθηκε είσπραξη 992,00 €"));
    // The re-read refreshed the list: the invoice is settled now, which used to take the form and its alert with it.
    await waitFor(() => expect(within(screen.getByRole("table", { name: "Καταγεγραμμένα τιμολόγια" }) ?? document.body).getAllByText("Εξοφλήθηκε").length).toBeGreaterThan(0));
    await waitFor(() => expect(within(dialog).getByText("Το τιμολόγιο είναι εξοφλημένο.")).toBeVisible());
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Βρέθηκε είσπραξη 992,00 €");
    expect(within(dialog).getByRole("alert")).toHaveTextContent("συνάδελφος");
    expect(api.count("POST", `/invoices/${invoice.id}/payments`)).toBe(1);
    expect(within(dialog).queryByRole("button", { name: "Δοκιμάστε ξανά" })).toBeNull();
  });

  it("offers no receipt button on a settled invoice", async () => {
    await open();
    expect(screen.queryByRole("button", { name: "Καταγραφή είσπραξης: Α-0398" })).toBeNull();
  });
});

describe("administrator controls", () => {
  it("offers deletion to an administrator and asks first, naming the invoice and its amount", async () => {
    const api = await open();
    await userEvent.click(screen.getByRole("button", { name: "Διαγραφή: Α-0407" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Α-0407");
    expect(dialog).toHaveTextContent("800,00 €");
    expect(api.invoices().some((invoice) => invoice.externalNumber === "Α-0407")).toBe(true);
    await userEvent.click(within(dialog).getByRole("button", { name: "Άκυρο" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("deletes after confirming: the toast appears although the row and the dialog are gone, and the focus goes to the table heading", async () => {
    const api = await open();
    let deleted = false;
    server.use(
      http.delete(`${API}/invoices/:invoiceId`, () => {
        deleted = true;
        return new HttpResponse(null, { status: 204 });
      }),
      http.get(`${API}/invoices`, () =>
        HttpResponse.json({ invoices: api.invoices().filter((invoice) => !(deleted && invoice.externalNumber === "Α-0407")) }),
      ),
    );
    await userEvent.click(screen.getByRole("button", { name: "Διαγραφή: Α-0407" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Διαγραφή" }));

    expect(await screen.findByText("Το τιμολόγιο Α-0407 διαγράφηκε.")).toBeVisible();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByRole("button", { name: "Καταγραφή είσπραξης: Α-0407" })).toBeNull();
    const heading = screen.getByRole("heading", { name: "Καταγεγραμμένα τιμολόγια" });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  it("does not render any delete control for a person who is not an administrator", async () => {
    await open("NP");
    expect(screen.getAllByRole("button", { name: /^Καταγραφή είσπραξης/ }).length).toBeGreaterThan(0);
    expect(screen.queryAllByRole("button", { name: /^Διαγραφή/ })).toHaveLength(0);
    expect(screen.queryAllByRole("button", { name: /^Εισπράξεις/ })).toHaveLength(0);
  });

  it("lists the receipts of a settled invoice for an administrator, each with a confirmed delete", async () => {
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Εισπράξεις: Α-0398" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: /^Διαγραφή/ }));
    expect(dialog).toHaveTextContent("Α-0398");
    expect(dialog).toHaveTextContent("3.844,00 €");
    expect(within(dialog).getByRole("button", { name: "Άκυρο" })).toBeVisible();
  });
});

describe("an empty practice", () => {
  it("shows zeros and the empty texts, never NaN", async () => {
    installOfficeApi();
    server.use(
      http.get(`${API}/finance/statement`, () =>
        HttpResponse.json({
          month: "2026-12",
          current: { billableMinutes: 0, billableAmountCents: 0, nonBillableMinutes: 0, receiptsCents: 0, outstandingGrossCents: 0 },
          ledger: {
            months: ["2026-10", "2026-11", "2026-12"],
            totals: ["2026-10", "2026-11", "2026-12"].map((month) => ({ month, billableMinutes: 0, billableAmountCents: 0 })),
            clients: [],
          },
          receipts: ["07", "08", "09", "10", "11", "12"].map((m) => ({ month: `2026-${m}`, cents: 0, partial: m === "12" })),
        }),
      ),
      http.get(`${API}/invoices`, () => HttpResponse.json({ invoices: [] })),
    );
    // A phone-width screen whose tables are wider than their container: a table with rows opens scrolled to its end, an empty one does not.
    const original = window.matchMedia;
    Object.defineProperty(window, "matchMedia", { configurable: true, value: () => ({ matches: true }) });
    Object.defineProperty(HTMLElement.prototype, "scrollWidth", { configurable: true, get: () => 900 });
    try {
      const { container } = renderWithProviders(createElement(FinanceScreen));
      await screen.findByText(/Δεν έχουν καταγραφεί τιμολόγια/);
      expect(screen.getByText(/Δεν υπάρχει χρεώσιμος χρόνος/)).toBeVisible();
      const scroller = screen.getByRole("table", { name: "Χρεώσιμος χρόνος ανά πελάτη και μήνα" }).closest<HTMLElement>(".tw");
      expect(scroller?.scrollLeft, "an empty billable table is not scrolled").toBe(0);
      checkEmptyPractice(container);
    } finally {
      Object.defineProperty(window, "matchMedia", { configurable: true, value: original });
      delete (HTMLElement.prototype as { scrollWidth?: number }).scrollWidth;
    }
  });
});


function checkEmptyPractice(container: HTMLElement) {
  expect(container.textContent).toContain("0,00 €");
  expect(container.textContent).toContain("0 ώ");
  expect(container.textContent).not.toMatch(/NaN|undefined|Infinity/);
  const receipts = screen.getByRole("table", { name: "Εισπράξεις ανά μήνα" });
  expect(within(receipts).getAllByRole("row")).toHaveLength(6);
}
