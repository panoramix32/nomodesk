// Wave 3 acceptance, Οικονομικά: the statement, the ledgers of billable time and of recorded invoices, the form that records an
// invoice and the record of a receipt. Component level: /finance is rendered by its route path inside the signed-in layout with
// the demo seed on the reference day 14/12/2026 and the finance routes served by MSW (fixtures/demo-api-w3-office.ts), which
// computes its figures from the seed and from the recorded invoices of SPEC section 9: 19,83 ώ and 2.309,17 € billable in
// December, receipts of 5.844,00 €, 7.647,20 € outstanding with VAT. The criteria name results, not widgets, so the tests find
// controls by the words of the criteria and by the vocabulary below.
//
// Vocabulary the screen must offer (S-WEB-15, prototype vFinance):
//   heading level 1 "Οικονομικά"; button "Καταγραφή τιμολογίου" opens the form
//   the statement: one sentence in one element ("Τον Δεκέμβριο καταγράφηκαν 19,83 ώ χρεώσιμου χρόνου αξίας 2.309,17 €, και 0 ώ μη
//     χρεώσιμου. Εισπράχθηκαν 5.844,00 €. Ανεξόφλητα καταγεγραμμένα τιμολόγια: 7.647,20 € με ΦΠΑ.")
//   tables (role `table`, a caption or label names each; rows are `row`s):
//     billable time per client and month: header "Πελάτης", the months "Οκτώβριος", "Νοέμβριος", "Δεκέμβριος" and "Καταγεγραμμένα
//       τιμολόγια"; a client row ends with the numbers of its invoices of the three months, each with its status word
//     "Καταγεγραμμένα τιμολόγια": headers "Αριθμός", "Ημ/νία", "Πελάτης", "Καθαρό", "Εισπράχθηκε…", "Κατάσταση"; the statuses read
//       "Ανεξόφλητο", "μερική είσπραξη" and "Εξοφλήθηκε"; an invoice row holds the dates as dd/mm or dd/mm/yyyy and the money as
//       "1.200,00 €"; a button "Καταγραφή είσπραξης: <number>" on each invoice row
//     receipts per month: one row per month, "Ιούλιος" to "Δεκέμβριος", each with its amount as text
//   the record-invoice form (a `form`): fields (textboxes, except the client) "Πελάτης" (select, the options carry the short
//     name), "Αριθμός", "Ημ/νία", "Καθαρό €"; the text that the invoice is issued in the accounting program and recorded here
//     ("Το τιμολόγιο εκδίδεται στο λογιστικό σας πρόγραμμα· εδώ καταγράφεται με τον αριθμό του."); buttons "Καταγραφή" and "Άκυρο";
//     an error is the field's own (aria-invalid and an aria-describedby text in Greek)
//   the record-receipt form (a `form` or a `dialog`): textboxes "Ποσό" and "Ημ/νία" and a button that starts with "Καταγραφή"
//   the page has no control to issue, print or send an invoice
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { formatDateShort, formatMoney } from "@nomodesk/shared";
import { describe, expect, it, vi } from "vitest";
import { TODAY } from "../fixtures/demo-data";
import { ids } from "../fixtures/demo-api";
import { installOfficeApi, type OfficeApi } from "../fixtures/demo-api-w3-office";
import { errorTextOf, main, norm, smallestElementWith, within } from "../fixtures/dom";
import { renderRouteW3Office } from "../fixtures/route-w3-office";
import { GREEK_LETTERS, usePinnedBrowserClock } from "../fixtures/w2-dom";

vi.mock("next/navigation", async () => (await import("../fixtures/route")).navigationModule);

const lower = (text: string): string => norm(text).toLocaleLowerCase("el-GR");
const STATUS_WORD = { unpaid: "ανεξόφλητο", partial: "μερική είσπραξη", paid: "εξοφλήθηκε" } as const;

async function openFinance(api: OfficeApi = installOfficeApi()) {
  const rendered = await renderRouteW3Office("/finance");
  expect(rendered.found, "a page exists at /finance").toBe(true);
  await screen.findByRole("heading", { level: 1, name: "Οικονομικά" });
  await waitFor(() => expect(norm(main().textContent)).toContain("2.309,17 €"));
  return api;
}

const invoicesTable = (): HTMLElement => within(main()).getByRole("table", { name: "Καταγεγραμμένα τιμολόγια" });
const rowsOf = (root: HTMLElement): HTMLElement[] => within(root).getAllByRole("row");
const invoiceRow = (number: string): HTMLElement => {
  const found = rowsOf(invoicesTable()).find((row) => norm(row.textContent).includes(number));
  expect(found, `a row of "Καταγεγραμμένα τιμολόγια" for ${number}`).toBeDefined();
  return found as HTMLElement;
};

/** The form that records an invoice, opened with its button; returns its fields. */
async function openInvoiceForm() {
  await userEvent.click(within(main()).getByRole("button", { name: "Καταγραφή τιμολογίου" }));
  const client = (await screen.findByRole("combobox", { name: /^Πελάτης/ })) as HTMLSelectElement;
  const form = client.closest("form") as HTMLElement;
  expect(form, "the fields sit in a form").not.toBeNull();
  return {
    form,
    client,
    number: within(form).getByRole("textbox", { name: /^Αριθμός/ }),
    date: within(form).getByRole("textbox", { name: /^Ημ\/νία/ }),
    net: within(form).getByRole("textbox", { name: /^Καθαρό/ }),
    submit: () => within(form).getByRole("button", { name: "Καταγραφή" }),
  };
}

async function setText(field: HTMLElement, value: string): Promise<void> {
  await userEvent.clear(field);
  await userEvent.type(field, value);
}

async function pickClient(select: HTMLSelectElement, name: RegExp): Promise<void> {
  await userEvent.selectOptions(select, within(select).getByRole("option", { name }));
}

describe("Οικονομικά", () => {
  usePinnedBrowserClock();

  it("AC-FIN-1: the statement says that in December 19,83 ώ of billable time worth 2.309,17 € and 0 ώ of non-billable time were recorded, 5.844,00 € were received, and 7.647,20 € with VAT are outstanding", async () => {
    await openFinance();
    const statement = smallestElementWith(main(), ["19,83 ώ", "2.309,17 €", "0 ώ", "5.844,00 €", "7.647,20 €"]);
    expect(statement, "one element holds the whole statement").not.toBeNull();
    expect(statement).not.toBe(main());
    const text = norm((statement as Element).textContent);
    expect(text).toContain("Δεκέμβριο");
    expect(text).toContain("ΦΠΑ");
    expect(text).not.toMatch(/NaN|undefined/);
  });

  it("AC-FIN-3: recording Α-0408 for Ραφαηλίδης on today's date with net 1.200,00 lists it with net 1.200,00 € and 'Ανεξόφλητο', the form says that the invoice is issued in the accounting program and only recorded here, and the page offers no way to issue, print or send an invoice", async () => {
    const api = await openFinance();
    const fields = await openInvoiceForm();
    expect(lower(fields.form.textContent ?? "")).toContain("εκδίδεται στο λογιστικό");
    expect(lower(fields.form.textContent ?? "")).toContain("καταγράφεται");

    await pickClient(fields.client, /Ραφαηλίδης/);
    await setText(fields.number, "Α-0408");
    await setText(fields.date, "14/12/2026");
    await setText(fields.net, "1.200,00");
    await userEvent.click(fields.submit());

    await waitFor(() => expect(api.count("POST", "/invoices")).toBe(1));
    expect(api.bodies("POST", "/invoices")[0]).toMatchObject({
      clientId: ids.client("c2"),
      externalNumber: "Α-0408",
      issuedOn: TODAY,
      netCents: 120_000,
    });
    const row = await waitFor(() => {
      const found = invoiceRow("Α-0408");
      expect(norm(found.textContent)).toContain("1.200,00 €");
      return found;
    });
    expect(lower(row.textContent ?? "")).toContain(STATUS_WORD.unpaid);

    const controls = [...within(main()).queryAllByRole("button"), ...within(main()).queryAllByRole("link")].map((control) => norm(control.getAttribute("aria-label") ?? control.textContent));
    expect(controls.filter((name) => /έκδοση|εκδώστε|εκτύπωση|εκτυπώστε|αποστολή|στείλτε|pdf/i.test(name))).toEqual([]);
  });

  it("AC-FIN-7: submitting the record-invoice form with net '0', '-5' and 'abc' saves nothing and the net field shows a Greek error each time", async () => {
    const api = await openFinance();
    const fields = await openInvoiceForm();
    await pickClient(fields.client, /Ραφαηλίδης/);
    await setText(fields.number, "Α-0409");
    await setText(fields.date, "14/12/2026");

    for (const net of ["0", "-5", "abc"]) {
      await setText(fields.net, net);
      await userEvent.click(fields.submit());
      await waitFor(() => expect(fields.net, `the net field is marked invalid for "${net}"`).toHaveAttribute("aria-invalid", "true"));
      const message = errorTextOf(fields.net);
      expect(message, `a message for "${net}"`).not.toBe("");
      expect(message).toMatch(GREEK_LETTERS);
      expect(api.count("POST", "/invoices"), `nothing is sent for "${net}"`).toBe(0);
    }
  });

  it("AC-FIN-8: the ΒΟΡΤΥΠ row lists Α-0398 and Α-0392 with 'εξοφλήθηκε', the Nordwind row lists Α-0405 with 'μερική είσπραξη', and 'Καταγεγραμμένα τιμολόγια' shows number, date, client, net, received and status for each invoice", async () => {
    const api = await openFinance();
    const table = invoicesTable();
    const clientRows = within(main())
      .getAllByRole("row")
      .filter((row) => !table.contains(row));

    const vortyp = clientRows.filter((row) => ["ΒΟΡΤΥΠ", "Α-0398", "Α-0392"].every((part) => norm(row.textContent).includes(part)));
    expect(vortyp, "one client row for ΒΟΡΤΥΠ holds both invoices of the three months").toHaveLength(1);
    expect(lower(vortyp[0]?.textContent ?? "")).toContain(STATUS_WORD.paid);
    for (const older of ["Α-0364", "Α-0352"]) expect(norm(vortyp[0]?.textContent), "no invoice older than October").not.toContain(older);

    const nordwind = clientRows.filter((row) => ["Nordwind", "Α-0405"].every((part) => norm(row.textContent).includes(part)));
    expect(nordwind, "one client row for Nordwind holds Α-0405").toHaveLength(1);
    expect(lower(nordwind[0]?.textContent ?? "")).toContain(STATUS_WORD.partial);
    expect(norm(nordwind[0]?.textContent)).not.toContain("Α-0371");

    const headers = within(table).getAllByRole("columnheader").map((header) => norm(header.textContent));
    for (const word of ["Αριθμός", "Ημ/νία", "Πελάτης", "Καθαρό", "Εισπράχθηκε", "Κατάσταση"]) {
      expect(headers.some((header) => header.startsWith(word)), `a column "${word}"`).toBe(true);
    }
    const invoices = api.invoices();
    expect(invoices).toHaveLength(11);
    for (const invoice of invoices) {
      const text = norm(invoiceRow(invoice.externalNumber).textContent);
      expect(text, `${invoice.externalNumber}: date`).toContain(formatDateShort(invoice.issuedOn));
      expect(text, `${invoice.externalNumber}: client`).toContain(invoice.clientShortName ?? invoice.clientName);
      expect(text, `${invoice.externalNumber}: net`).toContain(formatMoney(invoice.netCents));
      if (invoice.paidCents > 0) expect(text, `${invoice.externalNumber}: received`).toContain(formatMoney(invoice.paidCents));
      expect(lower(text), `${invoice.externalNumber}: status`).toContain(STATUS_WORD[invoice.status]);
    }
    expect(norm(invoiceRow("Α-0405").textContent)).toContain("4.500,00 €");
    expect(norm(invoiceRow("Α-0405").textContent)).toContain("2.000,00 €");
  });

  it("AC-FIN-10: 'Καταγραφή είσπραξης' on Α-0407 with 992,00 € and today's date makes it 'Εξοφλήθηκε', raises the December receipts to 6.836,00 € and lowers the outstanding amount to 6.655,20 €", async () => {
    const api = await openFinance();
    const receiptsRow = (amount: string): HTMLElement | undefined =>
      within(main())
        .getAllByRole("row")
        .find((row) => norm(row.textContent).includes("Δεκέμβριος") && norm(row.textContent).includes(amount) && !/Α-\d{4}/.test(norm(row.textContent)));
    expect(receiptsRow("5.844,00 €"), "the December receipts start at 5.844,00 €").toBeDefined();
    expect(lower(invoiceRow("Α-0407").textContent ?? "")).toContain(STATUS_WORD.unpaid);

    const button = within(invoiceRow("Α-0407")).getByRole("button", { name: (name) => name.startsWith("Καταγραφή είσπραξης") && name.includes("Α-0407") });
    await userEvent.click(button);
    const amount = await screen.findByRole("textbox", { name: /^Ποσό/ });
    const container = amount.closest<HTMLElement>('[role="dialog"], form') as HTMLElement;
    expect(container, "the amount sits in a form or a dialog").not.toBeNull();
    await setText(amount, "992,00");
    await setText(within(container).getByRole("textbox", { name: /^Ημ\/νία/ }), "14/12/2026");
    await userEvent.click(within(container).getByRole("button", { name: /^Καταγραφή/ }));

    const invoice = api.invoices().find((i) => i.externalNumber === "Α-0407");
    await waitFor(() => expect(api.count("POST", `/invoices/${invoice?.id}/payments`)).toBe(1));
    expect(api.bodies("POST", `/invoices/${invoice?.id}/payments`)[0]).toMatchObject({ receivedOn: TODAY, amountCents: 99_200 });

    await waitFor(() => expect(lower(invoiceRow("Α-0407").textContent ?? "")).toContain(STATUS_WORD.paid));
    await waitFor(() => expect(receiptsRow("6.836,00 €"), "the December receipts rise to 6.836,00 €").toBeDefined());
    await waitFor(() => {
      const statement = smallestElementWith(main(), ["6.836,00 €", "6.655,20 €"]);
      expect(statement, "the statement shows the new receipts and the outstanding amount").not.toBeNull();
      expect(statement).not.toBe(main());
    });
  });
});
