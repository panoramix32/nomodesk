// Builder tests of the access log: who may read it, what each answer and page leaves on screen, and what is requested.
import { AuditListResponse, PROBLEM_CODES, type AuditEntry } from "@nomodesk/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { API, ids, problem } from "../../../../test/fixtures/demo-api";
import { installAdminApi, seededAuditRows } from "../../../../test/fixtures/demo-api-w3-admin";
import { USERS } from "../../../../test/fixtures/demo-data";
import { renderRouteW3 } from "../../../../test/fixtures/route-w3-admin";
import { server } from "../../../../test/setup/server";

vi.mock("next/navigation", async () => (await import("../../../../test/fixtures/route")).navigationModule);

function rows(count: number, offset = 0): AuditEntry[] {
  const [template] = seededAuditRows();
  return Array.from({ length: count }, (_, i) => ({
    ...(template as AuditEntry),
    id: `0000000d-0000-4000-8000-${String(offset + i + 1).padStart(12, "0")}`,
    requestId: `req-page-${offset + i + 1}`,
  }));
}

const dataRows = () =>
  screen.getAllByRole("row").filter((row) => within(row).queryAllByRole("columnheader").length === 0);

async function open(user: "MT" | "NP" = "MT", ...handlers: Parameters<typeof server.use>) {
  const api = installAdminApi({ user });
  if (handlers.length > 0) server.use(...handlers);
  const rendered = await renderRouteW3("/settings/audit");
  expect(rendered.found).toBe(true);
  await screen.findByRole("link", { name: "Πρότυπα" });
  return api;
}

describe("the access log", () => {
  it("answers a colleague with the not-available state and sends no request for the log", async () => {
    const api = await open("NP");
    expect(await screen.findByRole("heading", { name: /δεν βρέθηκε/ })).toBeInTheDocument();
    await waitFor(() => expect(api.answered("GET /me")).toBe(true));
    expect(api.calls.some((call) => call.path === "/audit")).toBe(false);
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("shows a captioned table in Athens time with the action and entity words, field names and counts", async () => {
    const [first] = seededAuditRows();
    await open(
      "MT",
      http.get(`${API}/audit`, () =>
        HttpResponse.json(
          AuditListResponse.parse({
            entries: [{ ...first, meta: { fields: ["phone", "email"], matterCount: 2 } }],
            nextCursor: null,
          }),
        ),
      ),
    );
    const table = await screen.findByRole("table", { name: /Καταγραφή πρόσβασης/ });
    const row = within(table).getAllByRole("row")[1] as HTMLElement;
    expect(row.textContent).toContain("14/12/2026 10:40");
    expect(row.textContent).toContain("ανάγνωση");
    expect(row.textContent).toContain("καρτέλα πελάτη");
    expect(row.textContent).toContain("Άλλαξαν: τηλέφωνο, email");
    expect(row.textContent).toContain("2 φάκελοι");
    expect(row.textContent, "no raw English meta key").not.toContain("matterCount");
    expect(screen.queryByRole("button", { name: /^Επόμενες/ })).toBeNull();
  });

  it("shows an access-log row the way a lawyer reads it: Greek count and field labels, the client by name, the ids behind a disclosure", async () => {
    const [first] = seededAuditRows();
    await open(
      "MT",
      http.get(`${API}/audit`, () =>
        HttpResponse.json(
          AuditListResponse.parse({
            entries: [
              { ...(first as AuditEntry), clientId: ids.client("c1"), meta: { count: 11, clientCount: 10, invoiceCount: 7, fields: ["leadPersonId", "somethingNew"] } },
            ],
            nextCursor: null,
          }),
        ),
      ),
    );
    const table = await screen.findByRole("table", { name: /Καταγραφή πρόσβασης/ });
    const row = within(table).getAllByRole("row")[1] as HTMLElement;
    const text = row.textContent ?? "";
    expect(text).toContain("11 εγγραφές");
    expect(text).toContain("10 πελάτες");
    expect(text).toContain("7 τιμολόγια");
    expect(text, "a known field name is a Greek label, an unknown one keeps its own name").toContain("υπεύθυνος, somethingNew");
    for (const raw of ["count:", "clientCount", "invoiceCount", "leadPersonId"]) expect(text, raw).not.toContain(raw);
    // The client is shown by its short name, as a link to its card.
    expect(within(row).getByRole("link", { name: "ΒΟΡΤΥΠ" })).toHaveAttribute("href", expect.stringContaining("/clients/"));
    // The full entity id and the request id stay available as text inside a disclosure, and the request is not a column.
    expect(row.querySelector("details")?.textContent).toContain(first?.entityId ?? "missing");
    expect(row.querySelector("details")?.textContent).toContain("req-audit-5");
    expect(within(table).queryByRole("columnheader", { name: "Αίτημα" })).toBeNull();
  });

  it("says when nothing matches", async () => {
    await open(
      "MT",
      http.get(`${API}/audit`, () => HttpResponse.json({ entries: [], nextCursor: null })),
    );
    expect(await screen.findByText(/Δεν υπάρχουν καταγραφές/)).toBeInTheDocument();
  });

  it("shows no next-page control for exactly 100 rows and one for a further page; a failed page keeps the rows shown", async () => {
    const queries: string[] = [];
    let failNext = true;
    const handler = http.get(`${API}/audit`, ({ request }) => {
      const url = new URL(request.url);
      queries.push(url.search);
      if (!url.searchParams.get("cursor")) return HttpResponse.json({ entries: rows(100), nextCursor: "c-2" });
      if (failNext) {
        failNext = false;
        return problem(500, PROBLEM_CODES.internal);
      }
      return HttpResponse.json({ entries: rows(1, 100), nextCursor: null });
    });
    await open("MT", handler);
    await waitFor(() => expect(dataRows()).toHaveLength(100));
    await userEvent.click(screen.getByRole("button", { name: /^Επόμενες 100/ }));
    expect(await screen.findByText(/επόμενη σελίδα δεν φορτώθηκε/)).toBeInTheDocument();
    expect(dataRows()).toHaveLength(100);
    await userEvent.click(screen.getByRole("button", { name: /^Δοκιμάστε ξανά/ }));
    await waitFor(() => expect(dataRows()).toHaveLength(101));
    expect(screen.queryByRole("button", { name: /^Επόμενες 100/ })).toBeNull();
    expect(queries.filter((q) => q.includes("cursor=c-2"))).toHaveLength(2);
  });

  it("starts again from the first page when the client filter changes, with one request per choice", async () => {
    const api = await open();
    await waitFor(() => expect(dataRows()).toHaveLength(api.auditRows.length));
    const client = screen.getByLabelText(/^Πελάτης/) as HTMLSelectElement;
    const option = Array.from(client.options).find((o) => o.textContent?.includes("ΒΟΡΤΥΠ")) as HTMLOptionElement;
    await userEvent.selectOptions(client, option);
    await waitFor(() => expect(api.calls.filter((call) => call.path === "/audit")).toHaveLength(2));
    const last = api.calls.filter((call) => call.path === "/audit").at(-1);
    expect(last?.search).toContain(`clientId=${ids.client("c1")}`);
    expect(last?.search).not.toContain("cursor");
    await waitFor(() => expect(dataRows()).toHaveLength(2));
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(api.calls.filter((call) => call.path === "/audit")).toHaveLength(2);
  });

  const auditCalls = (api: { calls: { path: string; search: string }[] }) =>
    api.calls.filter((call) => call.path === "/audit");

  it("never shows an older answer as current: clearing the filters and coming back both ask again", async () => {
    const api = await open();
    await waitFor(() => expect(dataRows()).toHaveLength(5));
    const [template] = seededAuditRows();
    api.auditRows.push({
      ...(template as AuditEntry),
      id: "0000000d-0000-4000-8000-000000000099",
      at: "2026-12-14T09:00:00.000Z",
      clientId: ids.client("c1"),
      requestId: "req-new",
    });
    const client = screen.getByLabelText(/^Πελάτης/) as HTMLSelectElement;
    const option = Array.from(client.options).find((o) => o.textContent?.includes("ΒΟΡΤΥΠ")) as HTMLOptionElement;
    await userEvent.selectOptions(client, option);
    await waitFor(() => expect(dataRows()).toHaveLength(3));
    await userEvent.click(screen.getByRole("button", { name: /^Καθαρισμός/ }));
    await waitFor(() => expect(dataRows()).toHaveLength(6));
    expect(dataRows()[0]?.textContent).toContain("11:00");
    expect(auditCalls(api)).toHaveLength(3);
    expect(screen.getByText(/^Ενημερώθηκε \d{2}:\d{2}$/)).toBeInTheDocument();

    api.auditRows.push({
      ...(template as AuditEntry),
      id: "0000000d-0000-4000-8000-000000000098",
      at: "2026-12-14T09:30:00.000Z",
      requestId: "req-newer",
    });
    await userEvent.click(screen.getByRole("button", { name: /^Ανανέωση/ }));
    await waitFor(() => expect(dataRows()).toHaveLength(7));
    expect(auditCalls(api)).toHaveLength(4);
  });

  it("asks again when the page is opened again, instead of showing the earlier answer", async () => {
    const api = installAdminApi();
    const first = await renderRouteW3("/settings/audit");
    await waitFor(() => expect(dataRows()).toHaveLength(5));
    if (first.found) first.unmount();
    const [template] = seededAuditRows();
    api.auditRows.push({
      ...(template as AuditEntry),
      id: "0000000d-0000-4000-8000-000000000097",
      at: "2026-12-14T09:45:00.000Z",
    });
    await renderRouteW3("/settings/audit");
    await waitFor(() => expect(dataRows()).toHaveLength(6));
    expect(auditCalls(api)).toHaveLength(2);
  });

  it("sends exactly one request for a person and two dates applied together", async () => {
    const api = await open();
    await waitFor(() => expect(dataRows()).toHaveLength(5));
    await userEvent.selectOptions(screen.getByLabelText(/^Πρόσωπο/), ids.person("NP"));
    await userEvent.type(screen.getByLabelText(/^Από/), "01/12/2026");
    await userEvent.type(screen.getByLabelText(/^Έως/), "14/12/2026");
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(auditCalls(api)).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: /^Εφαρμογή/ }));
    await waitFor(() => expect(auditCalls(api)).toHaveLength(2));
    const sent = auditCalls(api).at(-1)?.search ?? "";
    expect(sent).toContain(`actorId=${ids.person("NP")}`);
    expect(sent).toContain("from=2026-12-01");
    expect(sent).toContain("to=2026-12-14");
    await waitFor(() => expect(dataRows()).toHaveLength(2));
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(auditCalls(api)).toHaveLength(2);
  });

  it("sends one request carrying the dates already chosen when a client is then picked", async () => {
    const api = await open();
    await waitFor(() => expect(dataRows()).toHaveLength(5));
    await userEvent.type(screen.getByLabelText(/^Από/), "13/12/2026");
    await userEvent.type(screen.getByLabelText(/^Έως/), "14/12/2026");
    const client = screen.getByLabelText(/^Πελάτης/) as HTMLSelectElement;
    await userEvent.selectOptions(client, ids.client("c1"));
    await waitFor(() => expect(auditCalls(api)).toHaveLength(2));
    expect(auditCalls(api).at(-1)?.search).toMatch(/clientId=.*from=2026-12-13.*to=2026-12-14/);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(auditCalls(api)).toHaveLength(2);
  });

  it("reads the role again after a refusal, so a demoted administrator lands on the not-available state", async () => {
    await open();
    await waitFor(() => expect(dataRows()).toHaveLength(5));
    const maria = USERS.find((u) => u.id === "MT");
    if (maria) maria.admin = false;
    await userEvent.click(screen.getByRole("button", { name: /^Ανανέωση/ }));
    expect(await screen.findByRole("heading", { name: /δεν βρέθηκε/ })).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });
});
