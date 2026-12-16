// Wave 4 acceptance, the payment dialog after a refusal. Component level: /finance is rendered by its route path inside the
// signed-in layout with the demo seed on the reference day 14/12/2026 and the finance routes served by MSW
// (fixtures/demo-api-w3-office.ts), which refuses a receipt larger than the open balance with 400 payment.exceeds-balance.
// A colleague's receipt is recorded in the fixture's own invoice rows while the dialog is open, which is what makes the
// request of the test refused and what the lists show afterwards.
import { TODAY } from "../fixtures/demo-data";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { installOfficeApi } from "../fixtures/demo-api-w3-office";
import { main, norm, within } from "../fixtures/dom";
import { renderRouteW3Office } from "../fixtures/route-w3-office";
import { usePinnedBrowserClock } from "../fixtures/w2-dom";

vi.mock("next/navigation", async () => (await import("../fixtures/route")).navigationModule);

const REFUSAL = "Το ποσό υπερβαίνει το υπόλοιπο του τιμολογίου.";
const lower = (text: string): string => norm(text).toLocaleLowerCase("el-GR");

const invoiceRow = (number: string): HTMLElement => {
  const table = within(main()).getByRole("table", { name: "Καταγεγραμμένα τιμολόγια" });
  const found = within(table).getAllByRole("row").find((row) => norm(row.textContent).includes(number));
  expect(found, `a row of "Καταγεγραμμένα τιμολόγια" for ${number}`).toBeDefined();
  return found as HTMLElement;
};
const receiptsRow = (amount: string): HTMLElement | undefined =>
  within(main())
    .getAllByRole("row")
    .find((row) => norm(row.textContent).includes("Δεκέμβριος") && norm(row.textContent).includes(amount) && !/Α-\d{4}/.test(norm(row.textContent)));

describe("the payment dialog after a refusal", () => {
  usePinnedBrowserClock();

  it("AC-FIN-11: a receipt of 992,00 € on Α-0407 that the API refuses with payment.exceeds-balance is sent once, the dialog keeps the alert with its Greek text and offers no 'Δοκιμάστε ξανά' until it is closed, and then Α-0407 reads 'Εξοφλήθηκε' and the December receipts 6.836,00 €", async () => {
    const api = installOfficeApi();
    const rendered = await renderRouteW3Office("/finance");
    expect(rendered.found, "a page exists at /finance").toBe(true);
    await screen.findByRole("navigation", { name: "Κύρια πλοήγηση" });
    await screen.findByRole("heading", { level: 1, name: "Οικονομικά" });
    await waitFor(() => expect(norm(main().textContent)).toContain("2.309,17 €"));
    expect(receiptsRow("5.844,00 €"), "the December receipts start at 5.844,00 €").toBeDefined();

    const invoice = api.invoices().find((candidate) => candidate.externalNumber === "Α-0407")!;
    const open = invoice.grossCents - invoice.paidCents;
    expect(open, "the open amount of Α-0407 is 992,00 €").toBe(99_200);
    await userEvent.click(within(invoiceRow("Α-0407")).getByRole("button", { name: (name) => name.startsWith("Καταγραφή είσπραξης") && name.includes("Α-0407") }));
    const dialog = await screen.findByRole("dialog");
    const amount = await within(dialog).findByRole("textbox", { name: /^Ποσό/ });

    // A colleague records the whole amount in the meantime: from now on the API lists the invoice as paid.
    invoice.payments.push({ id: "00000010-0000-4000-8000-0000000009f1", invoiceId: invoice.id, receivedOn: TODAY, amountCents: open, createdAt: `${TODAY}T08:00:00.000Z` });
    invoice.paidCents = invoice.grossCents;
    invoice.status = "paid";

    await userEvent.clear(amount);
    await userEvent.type(amount, "992,00");
    const date = within(dialog).getByRole("textbox", { name: /^Ημ\/νία/ });
    await userEvent.clear(date);
    await userEvent.type(date, "14/12/2026");
    await userEvent.click(within(dialog).getByRole("button", { name: /^Καταγραφή/ }));

    await waitFor(() => expect(api.count("POST", `/invoices/${invoice.id}/payments`)).toBe(1));
    const refusal = (): HTMLElement | undefined => within(dialog).queryAllByRole("alert").find((alert) => norm(alert.textContent).includes(REFUSAL));
    await waitFor(() => expect(refusal(), "an alert in the dialog holds the text of payment.exceeds-balance").toBeDefined());
    expect(within(dialog).queryAllByRole("button", { name: "Δοκιμάστε ξανά" }), "0 controls named Δοκιμάστε ξανά").toHaveLength(0);
    expect(screen.queryByRole("dialog"), "the dialog is still open").not.toBeNull();
    expect(api.count("POST", `/invoices/${invoice.id}/payments`), "exactly 1 POST request").toBe(1);

    await userEvent.click(within(dialog).getAllByRole("button", { name: "Κλείσιμο" })[0] as HTMLElement);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(lower(invoiceRow("Α-0407").textContent ?? "")).toContain("εξοφλήθηκε"));
    await waitFor(() => expect(receiptsRow("6.836,00 €"), "the December receipts read 6.836,00 €").toBeDefined());
    expect(api.count("POST", `/invoices/${invoice.id}/payments`)).toBe(1);
  });
});
