import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";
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

  it("renders the edit button and the new-matter link beside the name and leaves the danger zone empty for a non-admin", async () => {
    const api = installDemoApi({ user: "NP" });
    const { container } = renderWithProviders(<ClientCard clientId={ids.client("c1")} />);
    await screen.findByRole("heading", { level: 1 });
    await waitFor(() => expect(api.answered("GET /me")).toBe(true));
    const text = createTranslator({ locale: "el", messages, namespace: "newClient" });
    const buttons = within(container).queryAllByRole("button");
    expect(buttons.map((button) => button.textContent)).toEqual([text("edit.open")]);
    expect(within(container).getByRole("link", { name: text("newMatter") })).toHaveAttribute("href", expect.stringContaining(ids.client("c1")));
    const privacy = createTranslator({ locale: "el", messages, namespace: "privacy" });
    expect(within(container).queryByRole("heading", { name: privacy("controls.title") })).toBeNull();
  });

  it("renders the danger zone at the foot of the card for an admin", async () => {
    installDemoApi({ user: "MT" });
    const { container } = renderWithProviders(<ClientDangerZone client={bareCard().client} />);
    const privacy = createTranslator({ locale: "el", messages, namespace: "privacy" });
    expect(await within(container).findByRole("heading", { name: privacy("controls.title") })).toBeInTheDocument();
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

  it("renders the empty action inside the empty state of a client without an active matter, and nothing without one", async () => {
    installDemoApi();
    const card = clientCardResponse("c1");
    server.use(http.get(`${API}/clients/:clientId`, () => HttpResponse.json({ ...card, activeMatters: [], lastEvent: null, nextStep: null })));
    const first = renderWithProviders(<ClientCard clientId={ids.client("c1")} emptyAction={<a href="/somewhere">slot-empty</a>} />);
    const link = await screen.findByRole("link", { name: "slot-empty" });
    expect(link.closest(".emptybox")).not.toBeNull();
    first.unmount();

    renderWithProviders(<ClientCard clientId={ids.client("c1")} />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("link", { name: "slot-empty" })).toBeNull();
  });

  it("writes each lead from the card's own answer and marks only a chain step with its place in the chain", async () => {
    installDemoApi();
    const card = clientCardResponse("c1");
    const first = card.activeMatters[0]!;
    const withChain = { ...first, nextStep: { ...first.nextStep!, chainPosition: 2, chainLength: 5 } };
    const withoutChain = { ...first, id: ids.matter("zz"), code: "X-1", nextStep: { ...first.nextStep!, chainPosition: null, chainLength: null } };
    server.use(http.get(`${API}/clients/:clientId`, () => HttpResponse.json({ ...card, activeMatters: [withChain, withoutChain] })));
    renderWithProviders(<ClientCard clientId={ids.client("c1")} />);
    await screen.findByRole("heading", { level: 1 });
    const folders = screen.getAllByRole("link").filter((link) => link.classList.contains("folder") || /folder/.test(link.className));
    expect(folders).toHaveLength(2);
    expect(folders[0]).toHaveTextContent(first.leadName);
    expect(folders[0]).toHaveTextContent(createTranslator({ locale: "el", messages, namespace: "client.folder" })("chainStep", { position: 2, length: 5 }));
    expect(folders[1]!.textContent).not.toContain("(");
  });
});
