import type { QueryClient } from "@tanstack/react-query";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse, delay } from "msw";
import { createTranslator } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClientCard } from "@/features/client/ClientCard";
import { messages } from "@/i18n/messages";
import { API, ids, problem } from "../../../test/fixtures/demo-api";
import { installAdminApi } from "../../../test/fixtures/demo-api-w3-admin";
import { CLIENTS } from "../../../test/fixtures/demo-data";
import { nav } from "../../../test/fixtures/route";
import { makeTestQueryClient, renderWithProviders } from "../../../test/setup/render";
import { server } from "../../../test/setup/server";

vi.mock("next/navigation", async () => (await import("../../../test/fixtures/route")).navigationModule);

const t = createTranslator({ locale: "el", messages, namespace: "privacy" });
const codes = createTranslator({ locale: "el", messages, namespace: "errors.codes" });
const nameOf = (key: string) => CLIENTS.find((c) => c.id === key)!.name;
const EMPTY_ZIP = new Uint8Array([0x50, 0x4b, 0x05, 0x06, ...new Array<number>(18).fill(0)]);

let clientsSnapshot: typeof CLIENTS;
let clicks: { href: string; download: string }[];

beforeEach(() => {
  clientsSnapshot = structuredClone(CLIENTS);
  nav.history = [];
  clicks = [];
  Object.assign(URL, { createObjectURL: vi.fn(() => "blob:export-1"), revokeObjectURL: vi.fn() });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    clicks.push({ href: this.href, download: this.download });
  });
});

afterEach(() => {
  CLIENTS.splice(0, CLIENTS.length, ...clientsSnapshot);
  vi.restoreAllMocks();
});

async function openCard(clientKey: string, user = "MT", client: QueryClient = makeTestQueryClient()) {
  const api = installAdminApi({ user });
  const rendered = renderWithProviders(<ClientCard clientId={ids.client(clientKey)} />, { client });
  const name = nameOf(clientKey);
  await screen.findByRole("heading", { level: 1, name });
  await screen.findByRole("heading", { level: 2, name: t("controls.title") });
  return { api, client, rendered, name };
}

async function openDialog() {
  await userEvent.click(await screen.findByRole("button", { name: t("delete.open") }));
  const dialog = await screen.findByRole("dialog");
  return { dialog, field: within(dialog).getByRole("textbox"), confirm: within(dialog).getByRole("button", { name: t("delete.confirm") }) };
}

const deletes = (requests: string[]) => requests.filter((request) => request.startsWith("DELETE /clients/"));

describe("data controls on the client card", () => {
  it("renders nothing while the role is unknown and nothing for a non-admin", async () => {
    let releaseMe: () => void = () => {};
    const { api } = await (async () => {
      const installed = installAdminApi({ user: "NP" });
      server.use(
        http.get(`${API}/me`, async () => {
          await new Promise<void>((resolve) => (releaseMe = resolve));
          return problem(500, "internal");
        }),
      );
      return { api: installed };
    })();
    renderWithProviders(<ClientCard clientId={ids.client("c1")} />);
    await screen.findByRole("heading", { level: 1, name: nameOf("c1") });
    expect(screen.queryByRole("heading", { name: t("controls.title") })).toBeNull();
    releaseMe();
    await waitFor(() => expect(api.calls.some((call) => call.path === "/me")).toBe(true));
    expect(screen.queryByRole("button", { name: t("delete.open") })).toBeNull();
    expect(screen.queryByRole("button", { name: t("export.action") })).toBeNull();
  });

  it("downloads a complete export through the browser and warns about privileged data", async () => {
    const { api } = await openCard("c1");
    expect(screen.getByText(t("export.warning"))).toBeInTheDocument();
    server.use(
      http.get(`${API}/clients/:clientId/export`, () => new HttpResponse(EMPTY_ZIP, { headers: { "content-type": "application/zip" } })),
    );
    await userEvent.click(screen.getByRole("button", { name: t("export.action") }));
    await waitFor(() => expect(clicks).toHaveLength(1));
    expect(clicks[0]!.href).toBe("blob:export-1");
    expect(clicks[0]!.download).toMatch(/\.zip$/);
    expect(api.requests).toContain(`GET /clients/${ids.client("c1")}/export`);
    expect(await screen.findByText(t("export.started"))).toBeInTheDocument();
  });

  it("shows the hourly limit and a refusal as text and saves nothing", async () => {
    await openCard("c1");
    server.use(http.get(`${API}/clients/:clientId/export`, () => problem(429, "rate-limited")));
    await userEvent.click(screen.getByRole("button", { name: t("export.action") }));
    expect(await screen.findByText(t("export.rateLimited"))).toBeInTheDocument();

    server.use(http.get(`${API}/clients/:clientId/export`, () => problem(403, "auth.forbidden")));
    await userEvent.click(screen.getByRole("button", { name: t("export.action") }));
    expect(await screen.findByText(codes("auth_forbidden"))).toBeInTheDocument();
    expect(clicks).toEqual([]);
  });

  it("does not save a ZIP that was cut off half way", async () => {
    await openCard("c1");
    server.use(
      http.get(`${API}/clients/:clientId/export`, () => new HttpResponse(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), { headers: { "content-type": "application/zip" } })),
    );
    await userEvent.click(screen.getByRole("button", { name: t("export.action") }));
    expect(await screen.findByText(t("export.incomplete"))).toBeInTheDocument();
    expect(clicks).toEqual([]);
  });
});

describe("client deletion dialog", () => {
  it("names everything that goes, what stays, shows the name to type and offers the export inside", async () => {
    await openCard("c4");
    const { dialog } = await openDialog();
    const text = dialog.textContent ?? "";
    for (const key of ["steps", "events", "links", "files", "finance"] as const) expect(text).toContain(t(`delete.items.${key}`));
    expect(text).toContain(t("delete.remains"));
    expect(text).toContain(t("delete.cannotUndo"));
    expect(text).toContain(nameOf("c4"));
    expect(within(dialog).getByRole("button", { name: t("export.action") })).toBeInTheDocument();
  });

  it("shows the whole list of what is destroyed without any action: every item is visible, none inside a closed disclosure", async () => {
    await openCard("c4");
    const { dialog } = await openDialog();
    const items = within(dialog).getAllByRole("listitem");
    expect(items.length).toBeGreaterThanOrEqual(6);
    const texts = items.map((item) => item.textContent ?? "");
    for (const key of ["steps", "events", "links", "files", "finance", "client"] as const) expect(texts).toContain(t(`delete.items.${key}`));
    expect(texts.some((text) => /\d/.test(text)), "the matters with their counts").toBe(true);
    for (const item of items) {
      const closed = item.closest("details:not([open])");
      expect(closed, "no list item sits inside a closed details").toBeNull();
    }
  });

  it("does not submit on Enter while the names differ and accepts a pasted name with a trailing space", async () => {
    const { api } = await openCard("c4");
    const { dialog, field, confirm } = await openDialog();
    await userEvent.type(field, "DELETE{Enter}");
    expect(deletes(api.requests)).toEqual([]);
    expect(within(dialog).getByText(t("delete.mismatch"))).toBeInTheDocument();
    expect(confirm).toBeDisabled();

    await userEvent.clear(field);
    await userEvent.click(field);
    await userEvent.paste(`${nameOf("c4")} `);
    expect(confirm).toBeEnabled();
  });

  it("deletes once, lands on the register with a toast and leaves nothing of the client in the cache", async () => {
    const { api, client, rendered, name } = await openCard("c4");
    client.setQueryData(["register", "client", null], { cached: true });
    client.setQueryData(["lookup", "abc"], { cached: true });
    const { field, confirm } = await openDialog();
    await userEvent.type(field, name);
    await userEvent.dblClick(confirm);

    await waitFor(() => expect(nav.history).toEqual(["/register"]));
    expect(deletes(api.requests)).toHaveLength(1);
    expect(api.bodies("DELETE", /\/clients\//)).toEqual([{ confirmName: name }]);
    expect(await screen.findByText(t("delete.done"))).toBeInTheDocument();
    expect(client.getQueryData(["register", "client", null])).toBeUndefined();
    expect(client.getQueryData(["lookup", "abc"])).toBeUndefined();
    expect(client.getQueryData(["me"])).toBeDefined();

    rendered.unmount();
    expect(client.getQueryData(["client", ids.client("c4")])).toBeUndefined();
  });

  it("puts a 400 on the field and a 503 in the dialog as catalogue text", async () => {
    await openCard("c4");
    const { dialog, field, confirm } = await openDialog();
    await userEvent.type(field, nameOf("c4"));
    server.use(http.delete(`${API}/clients/:clientId`, () => problem(400, "client.confirm-name-mismatch")));
    await userEvent.click(confirm);
    expect(await within(dialog).findByText(codes("client_confirm_name_mismatch"))).toBeInTheDocument();

    server.use(http.delete(`${API}/clients/:clientId`, () => problem(503, "storage.unavailable")));
    await userEvent.click(confirm);
    expect(await within(dialog).findByText(codes("storage_unavailable"))).toBeInTheDocument();
    expect(nav.history).toEqual([]);
  });

  it("after a lost answer reads the client again: still there offers an explicit retry, never a resend", async () => {
    const { api } = await openCard("c4");
    const { dialog, field, confirm } = await openDialog();
    await userEvent.type(field, nameOf("c4"));
    server.use(http.delete(`${API}/clients/:clientId`, () => HttpResponse.error()));
    await userEvent.click(confirm);

    expect(await within(dialog).findByText(t("delete.notDeleted"))).toBeInTheDocument();
    expect(deletes(api.requests)).toHaveLength(1);
    expect(within(dialog).getByRole("button", { name: t("delete.retry") })).toBeEnabled();
    expect(nav.history).toEqual([]);
  });

  it("after a lost answer a 404 on the re-read counts as deleted", async () => {
    const { api } = await openCard("c4");
    const { field, confirm } = await openDialog();
    await userEvent.type(field, nameOf("c4"));
    server.use(
      http.delete(`${API}/clients/:clientId`, () => problem(502, "internal")),
      http.get(`${API}/clients/:clientId`, () => problem(404, "not-found")),
    );
    await userEvent.click(confirm);
    await waitFor(() => expect(nav.history).toEqual(["/register"]));
    expect(deletes(api.requests)).toHaveLength(1);
  });

  it("cannot be closed with Escape while the request runs, and can afterwards", async () => {
    await openCard("c4");
    const { dialog, field, confirm } = await openDialog();
    await userEvent.type(field, nameOf("c4"));
    let release: () => void = () => {};
    server.use(
      http.delete(`${API}/clients/:clientId`, async () => {
        await new Promise<void>((resolve) => (release = resolve));
        await delay(1);
        return problem(403, "auth.forbidden");
      }),
    );
    await userEvent.click(confirm);
    await within(dialog).findByRole("button", { name: t("delete.deleting") });
    await userEvent.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBe(dialog);

    release();
    expect(await within(dialog).findByText(codes("auth_forbidden"))).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("button", { name: t("delete.open") })).toHaveFocus();
  });

  it("remembers an unknown outcome across closing and reopening: a 404 on the next request means the client is gone", async () => {
    const { api } = await openCard("c4");
    const first = await openDialog();
    await userEvent.type(first.field, nameOf("c4"));
    server.use(http.delete(`${API}/clients/:clientId`, () => HttpResponse.error()));
    await userEvent.click(first.confirm);
    expect(await within(first.dialog).findByText(t("delete.notDeleted"))).toBeInTheDocument();
    await userEvent.click(within(first.dialog).getByRole("button", { name: t("delete.cancel") }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    const second = await openDialog();
    await userEvent.type(second.field, nameOf("c4"));
    server.use(http.delete(`${API}/clients/:clientId`, () => problem(404, "not-found")));
    await userEvent.click(second.confirm);
    await waitFor(() => expect(nav.history).toEqual(["/register"]));
    expect(deletes(api.requests)).toHaveLength(2);
  });

  it("shows a 404 on a first request as a refusal, not as done", async () => {
    await openCard("c4");
    const { dialog, field, confirm } = await openDialog();
    await userEvent.type(field, nameOf("c4"));
    server.use(http.delete(`${API}/clients/:clientId`, () => problem(404, "not-found")));
    await userEvent.click(confirm);
    expect(await within(dialog).findByText(codes("not_found"))).toBeInTheDocument();
    expect(nav.history).toEqual([]);
  });

  it("does not start the export from inside the dialog while the deletion request runs", async () => {
    const { api } = await openCard("c4");
    const { dialog, field, confirm } = await openDialog();
    await userEvent.type(field, nameOf("c4"));
    let release: () => void = () => {};
    server.use(
      http.delete(`${API}/clients/:clientId`, async () => {
        await new Promise<void>((resolve) => (release = resolve));
        return problem(403, "auth.forbidden");
      }),
    );
    await userEvent.click(confirm);
    await within(dialog).findByRole("button", { name: t("delete.deleting") });
    await userEvent.click(within(dialog).getByRole("button", { name: t("export.action") }));
    expect(api.requests.filter((request) => request.endsWith("/export"))).toEqual([]);
    release();
    expect(await within(dialog).findByText(codes("auth_forbidden"))).toBeInTheDocument();
  });

  it("reports a finished deletion once: the toast speaks it, the extra announcement is gone", async () => {
    await openCard("c4");
    const { field, confirm } = await openDialog();
    await userEvent.type(field, nameOf("c4"));
    await userEvent.click(confirm);
    await waitFor(() => expect(nav.history).toEqual(["/register"]));
    expect(await screen.findAllByText(t("delete.done"))).toHaveLength(1);
    const live = screen.getByTestId("live-region");
    await expect(waitFor(() => expect(live).toHaveTextContent(t("delete.done")), { timeout: 200 })).rejects.toThrow();
  });
});
