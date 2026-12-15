// Builder tests of a chain edit that goes stale while the user edits: a colleague reopened a step, or the server moved the
// dates of the chain. The user's old list must never delete or overwrite what the other side did without a named,
// deliberate confirmation.
import type { Chain, MatterPageResponse } from "@nomodesk/shared";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { API, ids, matterByCode, problem } from "../../../../test/fixtures/demo-api";
import { installDemoApiW2 } from "../../../../test/fixtures/demo-api-w2";
import { main, within } from "../../../../test/fixtures/dom";
import { renderRouteW2 } from "../../../../test/fixtures/route-w2";
import { dmy } from "../../../../test/fixtures/w2-dom";
import { ACTIONS } from "../../../../test/fixtures/demo-data";
import { server } from "../../../../test/setup/server";

vi.mock("next/navigation", async () => (await import("../../../../test/fixtures/route")).navigationModule);

const CODE = "Φ-2026/033";
const title = (id: string): string => ACTIONS.find((a) => a.id === id)!.t;
const FIRST = title("a8");
const SECOND = title("a9");
const LAST = title("a10");
const REOPENED = title("a33");
const MINE = "my own wording of the first step";

type Edit = (chain: Chain) => Chain;

/** A matter page whose chain a colleague changed (version + 1) once `live.on` is true; the first save answers 409. */
async function staleMatter(edit: Edit) {
  const live = { on: false, chain: undefined as Chain | undefined };
  const api = installDemoApiW2({
    pages: {
      [CODE]: (page: MatterPageResponse) => {
        if (!live.on) return page;
        const chains = page.chains.map((chain, index) => (index === 0 ? edit({ ...chain, version: chain.version + 1 }) : chain));
        live.chain = chains[0];
        return { ...page, chains };
      },
    },
  });
  let accept = false;
  server.use(
    http.put(`${API}/matters/:matterId/chains/:chainId/steps`, async ({ request }) => {
      api.recorded.push({ method: "PUT", path: "/matters/x/chains/x/steps", body: await request.json() });
      return accept && live.chain ? HttpResponse.json(live.chain) : problem(409, "chain.stale");
    }),
  );
  const matter = matterByCode(CODE);
  const rendered = await renderRouteW2(`/matters/${ids.matter(matter.id)}`);
  expect(rendered.found).toBe(true);
  await screen.findByRole("heading", { level: 1, name: matter.title });
  await userEvent.click(await screen.findByRole("button", { name: "Επεξεργασία" }));
  await screen.findByRole("button", { name: "Τέλος επεξεργασίας" });
  const field = (step: string) => within(main()).getByRole("textbox", { name: `Κείμενο βήματος: ${step}` }) as HTMLTextAreaElement;
  await userEvent.clear(field(FIRST));
  await userEvent.type(field(FIRST), MINE);
  live.on = true;
  await userEvent.click(screen.getByRole("button", { name: "Τέλος επεξεργασίας" }));
  await screen.findByText("Τα βήματα άλλαξαν από άλλον χρήστη.");
  await waitFor(() => expect(screen.getByRole("button", { name: /^Κράτηση των τρεχόντων βημάτων/ })).toBeEnabled());
  return {
    api,
    accept: () => {
      accept = true;
    },
    field,
    sent: () => api.bodies("PUT", /\/steps$/) as { version: number; steps: { id?: string; title: string; dueOn: string | null }[] }[],
  };
}

const reopen: Edit = (chain) => ({
  ...chain,
  steps: chain.steps.map((step) => (step.title === REOPENED ? { ...step, status: "open" as const, doneAt: null, doneBy: null } : step)),
});

const moveDates: Edit = (chain) => ({
  ...chain,
  steps: chain.steps.map((step) => (step.title === SECOND ? { ...step, dueOn: "2027-01-14" } : step)),
});

describe("a colleague reopened a step while the user edited", () => {
  it("keeps the reopened step and applies the user's own edit when the default action is chosen", async () => {
    const { field, sent, accept } = await staleMatter(reopen);
    await userEvent.click(screen.getByRole("button", { name: /^Κράτηση των τρεχόντων βημάτων/ }));
    await waitFor(() => expect(screen.queryByText("Τα βήματα άλλαξαν από άλλον χρήστη.")).toBeNull());
    // Nothing is sent by choosing it: the merged list is shown for review first.
    expect(sent()).toHaveLength(1);
    expect(field(REOPENED).value).toBe(REOPENED);
    expect(field(FIRST).value).toBe(MINE);
    accept();
    await userEvent.click(screen.getByRole("button", { name: "Τέλος επεξεργασίας" }));
    await waitFor(() => expect(sent()).toHaveLength(2));
    const second = sent()[1]!;
    expect(second.steps.map((step) => step.title)).toEqual([REOPENED, MINE, SECOND, LAST]);
    expect(second.version).toBe(sent()[0]!.version + 1);
  });

  it("asks by name before a save that would delete the reopened step, and sends nothing until confirmed", async () => {
    const { sent, accept } = await staleMatter(reopen);
    await userEvent.click(screen.getByRole("button", { name: "Αποθήκευση της λίστας μου όπως είναι" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(REOPENED)).toBeInTheDocument();
    expect(within(dialog).getByText("Θα αφαιρεθούν")).toBeInTheDocument();
    expect(sent()).toHaveLength(1);

    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(sent()).toHaveLength(1);

    accept();
    await userEvent.click(screen.getByRole("button", { name: "Αποθήκευση της λίστας μου όπως είναι" }));
    const again = await screen.findByRole("dialog");
    await userEvent.click(within(again).getByRole("button", { name: "Αφαίρεση και αντικατάσταση" }));
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]!.steps.map((step) => step.title)).toEqual([MINE, SECOND, LAST]);
  });

  it("discards the user's edits and shows the live steps when asked", async () => {
    const { field, sent } = await staleMatter(reopen);
    await userEvent.click(screen.getByRole("button", { name: "Απόρριψη των αλλαγών μου" }));
    await waitFor(() => expect(screen.queryByText("Τα βήματα άλλαξαν από άλλον χρήστη.")).toBeNull());
    expect(field(FIRST).value).toBe(FIRST);
    expect(field(REOPENED).value).toBe(REOPENED);
    expect(sent()).toHaveLength(1);
  });
});

describe("the server moved dates while the user edited", () => {
  it("does not send the user's untouched dates back over the server's", async () => {
    const { sent, accept } = await staleMatter(moveDates);
    await userEvent.click(screen.getByRole("button", { name: /^Κράτηση των τρεχόντων βημάτων/ }));
    await waitFor(() => expect(screen.queryByText("Τα βήματα άλλαξαν από άλλον χρήστη.")).toBeNull());
    expect((within(main()).getByRole("textbox", { name: `Ημερομηνία βήματος: ${SECOND}` }) as HTMLInputElement).value).toBe("14/01/2027");
    expect(dmy("2027-01-14")).toBe("14/01/2027");
    accept();
    await userEvent.click(screen.getByRole("button", { name: "Τέλος επεξεργασίας" }));
    await waitFor(() => expect(sent()).toHaveLength(2));
    const second = sent()[1]!;
    expect(second.steps.find((step) => step.title === SECOND)!.dueOn).toBe("2027-01-14");
    expect(second.steps.find((step) => step.title === MINE)!.dueOn).toBe(ACTIONS.find((a) => a.id === "a8")!.due);
  });

  it("names the overwritten date in the confirmation before the list is saved as it is", async () => {
    const { sent } = await staleMatter(moveDates);
    await userEvent.click(screen.getByRole("button", { name: "Αποθήκευση της λίστας μου όπως είναι" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Θα αντικατασταθούν")).toBeInTheDocument();
    expect(within(dialog).getByText(SECOND, { exact: false })).toBeInTheDocument();
    expect(within(dialog).getByText(/14\/01\/2027/)).toBeInTheDocument();
    expect(sent()).toHaveLength(1);
  });
});

const removeFirst: Edit = (chain) => ({ ...chain, steps: chain.steps.filter((step) => step.title !== FIRST) });

const swapLastTwo: Edit = (chain) => {
  const a = chain.steps.find((step) => step.title === SECOND)!;
  const b = chain.steps.find((step) => step.title === LAST)!;
  return {
    ...chain,
    steps: chain.steps.map((step) =>
      step.id === a.id ? { ...step, position: b.position, dueOn: b.dueOn } : step.id === b.id ? { ...step, position: a.position, dueOn: a.dueOn } : step,
    ),
  };
};

describe("a colleague removed the step the user edited", () => {
  it("reports the lost edit, does not bring the step back and sends no unknown id", async () => {
    const { field, accept, api } = await staleMatter(removeFirst);
    await userEvent.click(screen.getByRole("button", { name: /^Κράτηση των τρεχόντων βημάτων/ }));
    await waitFor(() => expect(screen.queryByText("Τα βήματα άλλαξαν από άλλον χρήστη.")).toBeNull());
    expect(screen.getByText(/αφαιρέθηκε από άλλον χρήστη· η αλλαγή σας δεν εφαρμόστηκε/)).toBeInTheDocument();
    expect(within(main()).queryByRole("textbox", { name: `Κείμενο βήματος: ${FIRST}` })).toBeNull();
    expect(field(SECOND).value).toBe(SECOND);
    // Nothing is left to save: the merged list is the live list, so finishing sends nothing (and never the removed step).
    accept();
    await userEvent.click(screen.getByRole("button", { name: "Τέλος επεξεργασίας" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Τέλος επεξεργασίας" })).toBeNull());
    expect(api.count("PUT", /\/steps$/)).toBe(1);
  });

  it("names the step in the confirmation of the list as it is, and still sends no unknown id", async () => {
    const { sent, accept } = await staleMatter(removeFirst);
    await userEvent.click(screen.getByRole("button", { name: "Αποθήκευση της λίστας μου όπως είναι" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Αφαιρέθηκαν από άλλον χρήστη και δεν θα σταλούν")).toBeInTheDocument();
    expect(within(dialog).getByText(FIRST)).toBeInTheDocument();
    expect(sent()).toHaveLength(1);
    accept();
    await userEvent.click(within(dialog).getByRole("button", { name: "Αφαίρεση και αντικατάσταση" }));
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]!.steps.map((step) => step.title)).toEqual([SECOND, LAST]);
  });
});

describe("a colleague reordered the steps while the user edited one", () => {
  it("keeps the colleague order with the dates the server gave them", async () => {
    const { sent, accept } = await staleMatter(swapLastTwo);
    await userEvent.click(screen.getByRole("button", { name: /^Κράτηση των τρεχόντων βημάτων/ }));
    await waitFor(() => expect(screen.queryByText("Τα βήματα άλλαξαν από άλλον χρήστη.")).toBeNull());
    const shown = within(main())
      .getAllByRole("textbox", { name: /^Κείμενο βήματος:/ })
      .map((box) => (box as HTMLTextAreaElement).value);
    expect(shown).toEqual([MINE, LAST, SECOND]);
    accept();
    await userEvent.click(screen.getByRole("button", { name: "Τέλος επεξεργασίας" }));
    await waitFor(() => expect(sent()).toHaveLength(2));
    const second = sent()[1]!;
    expect(second.steps.map((step) => step.title)).toEqual([MINE, LAST, SECOND]);
    expect(second.steps[1]!.dueOn).toBe(ACTIONS.find((a) => a.id === "a9")!.due);
    expect(second.steps[2]!.dueOn).toBe(ACTIONS.find((a) => a.id === "a10")!.due);
  });

  it("lists the order change in the confirmation of the list as it is", async () => {
    const { sent } = await staleMatter(swapLastTwo);
    await userEvent.click(screen.getByRole("button", { name: "Αποθήκευση της λίστας μου όπως είναι" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Η σειρά των βημάτων θα αλλάξει")).toBeInTheDocument();
    expect(sent()).toHaveLength(1);
  });
});
