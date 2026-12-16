// Builder tests of the key of a draft: it lives with the draft in memory, is sent again only with an unchanged body, and is
// dropped with the draft.
import type { QueryClient } from "@tanstack/react-query";
import { PROBLEM_CODES } from "@nomodesk/shared";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http } from "msw";
import { describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";
import { EVENTS, MATTERS } from "../../../test/fixtures/demo-data";
import { API, ids, problem } from "../../../test/fixtures/demo-api";
import { installDemoApiW2 } from "../../../test/fixtures/demo-api-w2";
import { KEY_FORMAT, installKeyedApi, keyText, type KeyedApiOptions } from "../../../test/fixtures/demo-api-w4";
import { renderRouteW2 } from "../../../test/fixtures/route-w2";
import { usePinnedBrowserClock } from "../../../test/fixtures/w2-dom";
import { makeTestQueryClient } from "../../../test/setup/render";
import { server } from "../../../test/setup/server";

vi.mock("next/navigation", async () => (await import("../../../test/fixtures/route")).navigationModule);

const m = messages.composer;
const matter = MATTERS.find(
  (candidate) => candidate.status === "active" && EVENTS.some((event) => event.m === candidate.id),
)!;
const NOTE = "Spoke to the other side about the deadline.";

const noteField = () => screen.findByRole("textbox", { name: m.fields.note });
const saveButton = () => screen.getByRole("button", { name: m.save.submit });

async function renderMatter(client: QueryClient) {
  const rendered = await renderRouteW2(`/matters/${ids.matter(matter.id)}`, { client });
  if (!rendered.found) throw new Error("the matter page was not found");
  await screen.findByRole("heading", { level: 1, name: matter.title });
  return rendered;
}

async function start(options: KeyedApiOptions) {
  installDemoApiW2();
  const seen = installKeyedApi(options);
  const client = makeTestQueryClient();
  const rendered = await renderMatter(client);
  await userEvent.click(
    await screen.findByRole("button", { name: (name) => name.startsWith(m.bar.matter.split(";")[0] as string) }),
  );
  return { seen, client, rendered, note: await noteField() };
}

describe("the key of a composer draft", () => {
  usePinnedBrowserClock();

  it("is kept when the form is left and opened again with its unknown outcome, and sent again with the unchanged body", async () => {
    const { seen, client, rendered, note } = await start({ dropFirstEvent: true });
    await userEvent.type(note, NOTE);
    await userEvent.click(saveButton());
    await waitFor(() => expect(seen.eventCreate).toHaveLength(1));
    await screen.findAllByText(m.outcome.unreadable);
    rendered.unmount();
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);

    await renderMatter(client);
    expect(await noteField()).toHaveValue(NOTE);
    await userEvent.click(await screen.findByRole("button", { name: m.outcome.missing }));
    await waitFor(() => expect(seen.eventCreate).toHaveLength(2));
    expect(keyText(seen.eventCreate[1]!)).toBe(keyText(seen.eventCreate[0]!));
    expect(seen.eventCreate[1]!.body).toEqual(seen.eventCreate[0]!.body);
    expect(seen.eventCreate[1]!.outcome).toBe("replayed");
    await waitFor(() => expect(screen.queryByRole("textbox", { name: m.fields.note })).toBeNull());
    expect(seen.eventCreate).toHaveLength(2);
  });

  it("is not kept for a body that changed after the draft was restored", async () => {
    const { seen, client, rendered, note } = await start({ refuseFirstEvent: true });
    await userEvent.type(note, NOTE);
    await userEvent.click(saveButton());
    await waitFor(() => expect(seen.eventCreate).toHaveLength(1));
    await screen.findAllByText(m.save.failed);
    rendered.unmount();

    await renderMatter(client);
    const restored = await noteField();
    await userEvent.type(restored, " More.");
    await userEvent.click(saveButton());
    await waitFor(() => expect(seen.eventCreate).toHaveLength(2));
    expect(keyText(seen.eventCreate[0]!)).toMatch(KEY_FORMAT);
    expect(keyText(seen.eventCreate[1]!)).toMatch(KEY_FORMAT);
    expect(keyText(seen.eventCreate[1]!)).not.toBe(keyText(seen.eventCreate[0]!));
  });

  it("goes with the draft when the user answers that the entry exists already", async () => {
    const { seen, note } = await start({ dropFirstEvent: true });
    await userEvent.type(note, NOTE);
    await userEvent.click(saveButton());
    await waitFor(() => expect(seen.eventCreate).toHaveLength(1));
    await userEvent.click(await screen.findByRole("button", { name: m.outcome.exists }));
    await waitFor(() => expect(screen.queryByRole("textbox", { name: m.fields.note })).toBeNull());

    await userEvent.click(
      await screen.findByRole("button", { name: (name) => name.startsWith(m.bar.matter.split(";")[0] as string) }),
    );
    expect(await noteField()).toHaveValue("");
    await userEvent.type(await noteField(), NOTE);
    await userEvent.click(saveButton());
    await waitFor(() => expect(seen.eventCreate).toHaveLength(2));
    expect(keyText(seen.eventCreate[1]!)).not.toBe(keyText(seen.eventCreate[0]!));
  });

  it("is dropped after a 409 that calls it reused: the text is shown, the draft stays, and the next save makes a new key", async () => {
    const { seen, note } = await start({});
    const sent: Array<string | null> = [];
    server.use(
      http.post(`${API}/matters/:matterId/events`, ({ request }) => {
        sent.push(request.headers.get("idempotency-key"));
        return sent.length === 1 ? problem(409, PROBLEM_CODES.idempotencyKeyReused) : undefined;
      }),
    );
    await userEvent.type(note, NOTE);
    await userEvent.click(saveButton());
    await waitFor(() => expect(sent).toHaveLength(1));
    await screen.findAllByText(messages.errors.codes.idempotency_key_reused, { exact: false });
    expect(screen.getByRole("textbox", { name: m.fields.note })).toHaveValue(NOTE);

    await userEvent.click(saveButton());
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[0]).toMatch(KEY_FORMAT);
    expect(sent[1]).toMatch(KEY_FORMAT);
    expect(sent[1]).not.toBe(sent[0]);
    expect(seen.eventCreate).toHaveLength(1);
  });
});
