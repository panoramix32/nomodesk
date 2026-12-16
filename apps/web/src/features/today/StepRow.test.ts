// Builder tests of the step row: failed one-click time stays visible on the row, and focus survives completing a step.
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { API, ids, actionByTitle, installDemoApi } from "../../../test/fixtures/demo-api";
import { renderRoute } from "../../../test/fixtures/route";
import { server } from "../../../test/setup/server";

vi.mock("next/navigation", async () => (await import("../../../test/fixtures/route")).navigationModule);

const TITLE = "Τελικό σχέδιο σύμβασης εκτελούντος — εργαστήριο αναλύσεων";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

type Outcome = "fail" | "ok";
const failure = () => HttpResponse.json({ code: "internal" }, { status: 500 });

/** The quick-time endpoint of the step, answering each call as the test decides; calls are numbered from 0. */
function scriptQuickTime(outcomes: Array<Outcome | ReturnType<typeof deferred<Outcome>>>) {
  const path = `${API}/actions/${ids.action(actionByTitle(TITLE).id)}/quick-time`;
  const state = { calls: 0 };
  server.use(
    http.post(path, async () => {
      const outcome = outcomes[state.calls] ?? "ok";
      state.calls += 1;
      const settled = typeof outcome === "string" ? outcome : await outcome.promise;
      return settled === "fail" ? failure() : undefined;
    }),
  );
  return state;
}

const quickButton = (minutes: 15 | 30) => screen.findByRole("button", { name: `Καταγραφή ${minutes} λεπτών: ${TITLE}` });

describe("step row failures", () => {
  it.each([
    ["the failing request answers first", true],
    ["the succeeding request answers first", false],
  ])("keeps the alert for 15′ when two overlapping clicks end with one failure (%s)", async (_name, failFirst) => {
    installDemoApi();
    const gates = [deferred<Outcome>(), deferred<Outcome>()];
    const state = scriptQuickTime(gates);
    await renderRoute("/today");
    const quick15 = await quickButton(15);
    await userEvent.click(quick15);
    await userEvent.click(quick15);
    await waitFor(() => expect(state.calls).toBe(2));

    if (failFirst) {
      gates[0].resolve("fail");
      await screen.findByRole("alert");
      gates[1].resolve("ok");
    } else {
      gates[1].resolve("ok");
      await waitFor(() => expect(screen.getByText("καταγράφηκαν 15′ σήμερα")).toBeInTheDocument());
      gates[0].resolve("fail");
    }
    await waitFor(() => expect(screen.getByText("καταγράφηκαν 15′ σήμερα")).toBeInTheDocument());
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("15′");
  });

  it("does not clear a failure when an ordinary +15′ click later succeeds", async () => {
    installDemoApi();
    scriptQuickTime(["fail", "ok"]);
    await renderRoute("/today");
    await userEvent.click(await quickButton(15));
    await screen.findByRole("alert");
    await userEvent.click(await quickButton(15));
    await waitFor(() => expect(screen.getByText("καταγράφηκαν 15′ σήμερα")).toBeInTheDocument());
    expect(screen.getByRole("alert")).toHaveTextContent("15′");
  });

  it("shows every failed amount of one row, summed per amount, and lets the user dismiss them", async () => {
    installDemoApi();
    scriptQuickTime(["fail", "fail", "fail"]);
    await renderRoute("/today");
    await userEvent.click(await quickButton(15));
    await userEvent.click(await quickButton(15));
    await userEvent.click(await quickButton(30));
    await waitFor(() => expect(screen.getAllByRole("alert")).toHaveLength(2));
    const texts = screen.getAllByRole("alert").map((a) => a.textContent ?? "");
    expect(texts[0]).toContain("30′");
    expect(texts[1]).toContain("30′");

    await userEvent.click(within(screen.getAllByRole("alert")[0] as HTMLElement).getByRole("button", { name: "Κλείσιμο" }));
    await waitFor(() => expect(screen.getAllByRole("alert")).toHaveLength(1));
  });

  it("removes the entry when its own retry succeeds and the refetch shows the recorded minutes", async () => {
    installDemoApi();
    scriptQuickTime(["fail", "ok"]);
    await renderRoute("/today");
    await userEvent.click(await quickButton(15));
    const alert = await screen.findByRole("alert");
    await userEvent.click(within(alert).getByRole("button", { name: /Δοκιμή ξανά.*15′/ }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(screen.getByText("καταγράφηκαν 15′ σήμερα")).toBeInTheDocument();
  });

  it("keeps one entry, still visible, when its retry fails again, and allows another retry", async () => {
    installDemoApi();
    scriptQuickTime(["fail", "fail", "ok"]);
    await renderRoute("/today");
    await userEvent.click(await quickButton(15));
    const retry = () => within(screen.getByRole("alert")).getByRole("button", { name: /Δοκιμή ξανά.*15′/ });
    await screen.findByRole("alert");
    await userEvent.click(retry());
    await waitFor(() => expect(within(screen.getByRole("alert")).getByRole("button", { name: /Δοκιμή ξανά/ })).toBeEnabled());
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.getByRole("alert")).toHaveTextContent("15′");
    expect(screen.getByRole("alert")).not.toHaveTextContent("30′");

    await userEvent.click(retry());
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("sends a retry once while it is pending and does not take focus when the alert appears", async () => {
    installDemoApi();
    const gate = deferred<Outcome>();
    const state = scriptQuickTime(["fail", gate]);
    await renderRoute("/today");
    const quick15 = await quickButton(15);
    await userEvent.click(quick15);
    const alert = await screen.findByRole("alert");
    expect(document.activeElement).toBe(quick15);
    const retry = within(alert).getByRole("button", { name: /Δοκιμή ξανά.*15′/ });
    await userEvent.click(retry);
    await userEvent.click(retry);
    expect(state.calls).toBe(2);
    gate.resolve("ok");
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(state.calls).toBe(2);
  });
});

describe("the two kinds of failed one-click time", () => {
  const stepPath = () => `${API}/actions/${ids.action(actionByTitle(TITLE).id)}/quick-time`;

  it("says the outcome is unknown, and that a retry will not count twice, when the answer is a 5xx", async () => {
    installDemoApi();
    scriptQuickTime(["fail"]);
    await renderRoute("/today");
    await userEvent.click(await quickButton(15));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/Δεν ξέρουμε αν καταγράφηκαν 15′\. Η «Δοκιμή ξανά» δεν θα τα μετρήσει δύο φορές/);
    expect(alert).not.toHaveTextContent("Δεν καταγράφηκαν");
    expect(within(alert).getByRole("button", { name: /Δοκιμή ξανά.*15′/ })).toBeEnabled();
  });

  it("says the outcome is unknown when no answer arrives at all", async () => {
    installDemoApi();
    server.use(http.post(stepPath(), () => HttpResponse.error()));
    await renderRoute("/today");
    await userEvent.click(await quickButton(15));
    expect(await screen.findByRole("alert")).toHaveTextContent("Δεν ξέρουμε αν καταγράφηκαν 15′");
  });

  it("says nothing was recorded, with the problem's own text, when the server refuses with a 4xx", async () => {
    installDemoApi();
    server.use(http.post(stepPath(), () => HttpResponse.json({ code: "matter.archived" }, { status: 409 })));
    await renderRoute("/today");
    await userEvent.click(await quickButton(15));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Δεν καταγράφηκαν 15′: Ο φάκελος είναι αρχειοθετημένος και δεν δέχεται αλλαγές.");
    expect(alert).not.toHaveTextContent("Δεν ξέρουμε");
    expect(alert).not.toHaveTextContent("δύο φορές");
  });

  it("falls back to a plain not-recorded sentence for a refusal without a catalogue text", async () => {
    installDemoApi();
    server.use(http.post(stepPath(), () => HttpResponse.json({ code: "something.new" }, { status: 422 })));
    await renderRoute("/today");
    await userEvent.click(await quickButton(15));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Δεν καταγράφηκαν 15′ σε αυτό το βήμα.");
    expect(alert).not.toHaveTextContent("Δεν ξέρουμε");
  });

  it("removes the unknown-outcome notice when its retry goes through", async () => {
    installDemoApi();
    scriptQuickTime(["fail", "ok"]);
    await renderRoute("/today");
    await userEvent.click(await quickButton(15));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Δεν ξέρουμε αν καταγράφηκαν 15′");
    await userEvent.click(within(alert).getByRole("button", { name: /Δοκιμή ξανά.*15′/ }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(screen.getByText("καταγράφηκαν 15′ σήμερα")).toBeInTheDocument();
  });
});

describe("a lost answer on a row", () => {
  afterEach(() => vi.useRealTimers());

  it("stays lost with the same key when its retry fails again", async () => {
    installDemoApi();
    const keys: Array<string | null> = [];
    const stepPath = `${API}/actions/${ids.action(actionByTitle(TITLE).id)}/quick-time`;
    server.use(
      http.post(stepPath, ({ request }) => {
        keys.push(request.headers.get("Idempotency-Key"));
        return failure();
      }),
    );
    await renderRoute("/today");
    await userEvent.click(await quickButton(15));
    const alert = await screen.findByRole("alert");
    await userEvent.click(within(alert).getByRole("button", { name: /Δοκιμή ξανά.*15′/ }));
    await waitFor(() => expect(keys).toHaveLength(2));
    await waitFor(() => expect(within(screen.getByRole("alert")).getByRole("button", { name: /Δοκιμή ξανά/ })).toBeEnabled());
    expect(screen.getByRole("alert")).toHaveTextContent("Η «Δοκιμή ξανά» δεν θα τα μετρήσει δύο φορές");
    expect(keys[1]).toBe(keys[0]);
    expect(keys[0]).toBeTruthy();
  });

  it("drops the claim and the retry once the server no longer keeps the key, and tells to check the total", async () => {
    installDemoApi();
    scriptQuickTime(["fail"]);
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    await renderRoute("/today");
    await userEvent.click(await quickButton(15));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("δεν θα τα μετρήσει δύο φορές");

    await act(async () => {
      vi.advanceTimersByTime(24 * 60 * 60 * 1000 + 1000);
    });
    const later = await screen.findByRole("alert");
    await waitFor(() => expect(later).toHaveTextContent("ελέγξτε το σύνολο του βήματος πριν καταγράψετε ξανά"));
    expect(later).toHaveTextContent("Δεν ξέρουμε αν καταγράφηκαν 15′.");
    expect(later).not.toHaveTextContent("δεν θα τα μετρήσει δύο φορές");
    expect(within(later).queryByRole("button", { name: /Δοκιμή ξανά/ })).toBeNull();
    expect(within(later).getByRole("button", { name: "Κλείσιμο" })).toBeEnabled();
  });
});

describe("a retry that the guard refuses", () => {
  afterEach(() => vi.useRealTimers());

  it("sends nothing and switches the row to the expired text when the timer had not fired", async () => {
    installDemoApi();
    const state = scriptQuickTime(["fail"]);
    vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
    await renderRoute("/today");
    await userEvent.click(await quickButton(15));
    const alert = await screen.findByRole("alert");
    const retry = within(alert).getByRole("button", { name: /Δοκιμή ξανά.*15′/ });
    // The clock jumps past the trusted time without any timer or event reaching the row (a woken laptop).
    vi.setSystemTime(Date.now() + 24 * 60 * 60 * 1000);
    await userEvent.click(retry);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("ελέγξτε το σύνολο του βήματος πριν καταγράψετε ξανά"));
    expect(within(screen.getByRole("alert")).queryByRole("button", { name: /Δοκιμή ξανά/ })).toBeNull();
    expect(state.calls).toBe(1);
  });
});

describe("focus after completing a step", () => {
  it("lands on a neighbouring checkbox, not on the page body, once the row is gone", async () => {
    installDemoApi();
    await renderRoute("/today");
    const box = await screen.findByRole("checkbox", { name: new RegExp(TITLE) });
    box.focus();
    await userEvent.keyboard(" ");
    await waitFor(() => expect(screen.queryByRole("checkbox", { name: new RegExp(TITLE) })).toBeNull());
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
    expect((document.activeElement as HTMLElement).getAttribute("type")).toBe("checkbox");
  });
});

describe("step row place in a chain", () => {
  it("writes the place in the chain only for a step whose answer carries a chain length", async () => {
    installDemoApi();
    type Row = { title: string; position: number | null; chainLength: number | null };
    const base = (await (await fetch(`${API}/today?scope=office`)).json()) as { overdue: Row[]; today: Row[]; upcoming: Row[] };
    const chained = [...base.overdue, ...base.today, ...base.upcoming].find((a) => a.position !== null && a.chainLength !== null)!;
    const strip = (rows: Row[]) => rows.map((a) => (a.title === chained.title ? { ...a, chainLength: null } : a));
    const patched = { ...base, overdue: strip(base.overdue), today: strip(base.today), upcoming: strip(base.upcoming) };
    server.use(http.get(`${API}/today`, () => HttpResponse.json(patched)));
    await renderRoute("/today");
    const checkbox = await screen.findByRole("checkbox", { name: `Ολοκληρώθηκε: ${chained.title}` });
    const row = checkbox.closest(".td-row") as HTMLElement;
    expect(row.textContent).not.toMatch(/βήμα \d+ από/);
    expect(row.textContent).not.toMatch(/βήμα \d/);
  });
});
