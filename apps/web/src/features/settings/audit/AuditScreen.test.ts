// Builder tests of the access log: who may read it, what each answer and page leaves on screen, and what is requested.
import { AuditListResponse, PROBLEM_CODES, type AuditEntry } from "@nomodesk/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { API, ids, problem } from "../../../../test/fixtures/demo-api";
import { installAdminApi, seededAuditRows } from "../../../../test/fixtures/demo-api-w3-admin";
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
    expect(row.textContent).toContain("πεδία: phone, email");
    expect(row.textContent).toContain("matterCount: 2");
    expect(screen.queryByRole("button", { name: /^Επόμενες/ })).toBeNull();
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
});
