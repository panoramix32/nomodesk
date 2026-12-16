// Builder tests of the payment dialog after a refusal for the balance. The office fixture serves the finance routes; over it
// each test answers the receipt with 400 `payment.exceeds-balance` and lists the invoice as a colleague left it. Texts come
// from the Greek catalogues, so no expectation is typed here.
import { InvoiceListResponse, PROBLEM_CODES, invoiceStatus, type Invoice } from "@nomodesk/shared";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import errors from "../../../messages/el/errors.json";
import finance from "../../../messages/el/finance.json";
import { API, problem } from "../../../test/fixtures/demo-api";
import { installOfficeApi } from "../../../test/fixtures/demo-api-w3-office";
import { main, norm, within } from "../../../test/fixtures/dom";
import { renderRouteW3Office } from "../../../test/fixtures/route-w3-office";
import { usePinnedBrowserClock } from "../../../test/fixtures/w2-dom";
import { server } from "../../../test/setup/server";
import { centsToInput } from "./money";

vi.mock("next/navigation", async () => (await import("../../../test/fixtures/route")).navigationModule);

const REFUSAL = errors.codes.payment_exceeds_balance;
const RETRY = finance.failure.retry;

interface Scenario {
  invoice: Invoice;
  posts: number;
  /** Cents a colleague has recorded since the dialog was drawn. */
  leave: (openCents: number) => void;
}

/** Opens the dialog of the first invoice with something open; the API refuses every receipt until `accept` is set. */
async function openDialog(accept?: () => Invoice | null) {
  const api = installOfficeApi();
  const seeded = api.invoices().find((candidate) => candidate.grossCents > candidate.paidCents) as Invoice;
  const scenario: Scenario = {
    invoice: structuredClone(seeded),
    posts: 0,
    leave: (openCents) => {
      const receivedOn = seeded.issuedOn;
      const amountCents = seeded.grossCents - openCents - seeded.paidCents;
      scenario.invoice.payments = [
        ...seeded.payments,
        { id: "00000010-0000-4000-8000-0000000009f1", invoiceId: seeded.id, receivedOn, amountCents, createdAt: `${receivedOn}T08:00:00.000Z` },
      ];
      scenario.invoice.paidCents = seeded.paidCents + amountCents;
      scenario.invoice.status = invoiceStatus(scenario.invoice.paidCents, scenario.invoice.grossCents);
    },
  };
  server.use(
    http.get(`${API}/invoices`, () =>
      HttpResponse.json(InvoiceListResponse.parse({ invoices: api.invoices().map((row) => (row.id === seeded.id ? scenario.invoice : row)) })),
    ),
    http.post(`${API}/invoices/${seeded.id}/payments`, () => {
      scenario.posts += 1;
      const accepted = accept?.() ?? null;
      return accepted ? HttpResponse.json(accepted) : problem(400, PROBLEM_CODES.paymentExceedsBalance);
    }),
  );
  const rendered = await renderRouteW3Office("/finance");
  expect(rendered.found).toBe(true);
  await screen.findByRole("heading", { level: 1, name: finance.title });
  const row = await waitFor(() => {
    const found = within(within(main()).getByRole("table", { name: finance.invoices.heading }))
      .getAllByRole("row")
      .find((candidate) => norm(candidate.textContent).includes(seeded.externalNumber));
    expect(found).toBeDefined();
    return found as HTMLElement;
  });
  await userEvent.click(within(row).getByRole("button", { name: (name) => name.startsWith(finance.payment.button) }));
  const dialog = await screen.findByRole("dialog");
  const amount = (await within(dialog).findByRole("textbox", { name: new RegExp(`^${finance.payment.amount}`) })) as HTMLInputElement;
  return { dialog, amount, scenario, seeded };
}

const submitButton = (dialog: HTMLElement) => within(dialog).getByRole("button", { name: new RegExp(`^${finance.payment.submit}`) });
const alertWith = (dialog: HTMLElement, text: string) => within(dialog).queryAllByRole("alert").find((alert) => norm(alert.textContent).includes(text));

describe("the payment dialog after a refusal for the balance", () => {
  usePinnedBrowserClock();

  it("keeps the alert with no retry and moves focus to it when the colleague settled the invoice", async () => {
    const { dialog, amount, scenario } = await openDialog();
    scenario.leave(0);
    await userEvent.click(submitButton(dialog));

    await waitFor(() => expect(alertWith(dialog, REFUSAL)).toBeDefined());
    expect(norm(alertWith(dialog, REFUSAL)?.textContent)).toBe(`${finance.payment.notRecorded} ${REFUSAL}`);
    expect(within(dialog).getAllByRole("button", { name: finance.failure.close }), "one close control: the header's").toHaveLength(1);
    expect(scenario.posts).toBe(1);
    expect(within(dialog).queryAllByRole("button", { name: RETRY })).toHaveLength(0);
    expect(within(dialog).queryByRole("button", { name: new RegExp(`^${finance.payment.submit}`) })).toBeNull();
    expect(norm(dialog.textContent)).toContain(finance.payment.settled);
    await waitFor(() => expect(alertWith(dialog, REFUSAL)).toHaveFocus());
    expect(amount).not.toBeInTheDocument();

    await userEvent.click(within(dialog).getAllByRole("button", { name: finance.failure.close })[0] as HTMLElement);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(scenario.posts).toBe(1);
  });

  it("keeps the form and takes the new balance into the amount when a colleague recorded only part of it", async () => {
    let accepted = false;
    const { dialog, amount, scenario } = await openDialog(() => (accepted ? scenario.invoice : null));
    const before = Number(amount.value.replace(/\./g, "").replace(",", "")) || 0;
    expect(before).toBeGreaterThan(30_000);
    scenario.leave(30_000);
    await userEvent.click(submitButton(dialog));

    await waitFor(() => expect((within(dialog).getByRole("textbox", { name: new RegExp(`^${finance.payment.amount}`) }) as HTMLInputElement).value).toBe(centsToInput(30_000)));
    // The stale refusal for the old amount is gone; one polite line says the open amount changed.
    expect(alertWith(dialog, REFUSAL)).toBeUndefined();
    const note = within(dialog).getByRole("status");
    expect(note).toHaveAttribute("aria-live", "polite");
    expect(norm(note.textContent)).toContain(finance.payment.notRecorded);
    expect(norm(note.textContent)).toContain(finance.payment.balanceChanged.split("{open}")[0]?.trim());
    expect(scenario.posts).toBe(1);
    expect(submitButton(dialog)).toBeEnabled();
    expect(within(dialog).queryAllByRole("button", { name: RETRY })).toHaveLength(0);

    // The retry is the same primary button, and it works on the new balance.
    accepted = true;
    await userEvent.click(submitButton(dialog));
    await waitFor(() => expect(scenario.posts).toBe(2));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("keeps a typed amount above an unchanged balance, with its error and no note", async () => {
    const { dialog, amount, scenario } = await openDialog();
    const typed = centsToInput((Number(amount.value.replace(/\./g, "").replace(",", "")) || 0) + 100);
    await userEvent.clear(amount);
    await userEvent.type(amount, typed);
    await userEvent.click(submitButton(dialog));

    await waitFor(() => expect(alertWith(dialog, REFUSAL)).toBeDefined());
    expect(scenario.posts).toBe(1);
    expect(amount.value).toBe(typed);
    expect(norm(within(dialog).getByRole("status").textContent)).toBe("");
  });
});
