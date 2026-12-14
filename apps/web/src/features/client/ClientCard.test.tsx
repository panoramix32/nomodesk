import { screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { ClientActions } from "./ClientActions";
import { ClientCard } from "./ClientCard";
import { ClientDangerZone } from "./ClientDangerZone";
import { API, clientCardResponse, ids, installDemoApi } from "../../../test/fixtures/demo-api";
import { renderWithProviders } from "../../../test/setup/render";
import { server } from "../../../test/setup/server";

vi.mock("next/navigation", async () => (await import("../../../test/fixtures/route")).navigationModule);

function bareCard() {
  const card = clientCardResponse("c1");
  return {
    ...card,
    client: { ...card.client, contactName: null, phone: null, email: null, taxId: null, dropboxRef: null, city: null, clientSince: null },
  };
}

describe("ClientCard", () => {
  it("shows a dash for each missing contact detail and never the word null", async () => {
    installDemoApi();
    server.use(http.get(`${API}/clients/:clientId`, () => HttpResponse.json(bareCard())));
    const { container } = renderWithProviders(<ClientCard clientId={ids.client("c1")} />);
    await screen.findByRole("heading", { level: 1 });
    const values = Array.from(container.querySelectorAll("dd")).map((node) => node.textContent);
    expect(values).toEqual(["—", "—", "—", "—"]);
    expect(container.textContent).not.toMatch(/null|undefined/);
  });

  it("renders no button and leaves the action and data regions empty for features that arrive later", async () => {
    installDemoApi();
    const { container } = renderWithProviders(<ClientCard clientId={ids.client("c1")} />);
    await screen.findByRole("heading", { level: 1 });
    expect(within(container).queryAllByRole("button")).toHaveLength(0);
    expect(ClientActions({ client: bareCard().client, hasActiveMatter: true })).toBeNull();
    expect(ClientDangerZone({ client: bareCard().client })).toBeNull();
  });

  it("shows the not-found state for an id the API rejects as invalid", async () => {
    installDemoApi();
    server.use(
      http.get(`${API}/clients/:clientId`, () =>
        HttpResponse.json({ type: "about:blank", title: "x", status: 400, code: "validation.failed" }, {
          status: 400,
          headers: { "content-type": "application/problem+json" },
        }),
      ),
    );
    renderWithProviders(<ClientCard clientId="not-an-id" />);
    expect(await screen.findByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("link")).toHaveAttribute("href", "/register");
  });
});
