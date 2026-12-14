// Builder tests of the step row: failed one-click time stays visible on the row, and focus survives completing a step.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { API, ids, actionByTitle, installDemoApi } from "../../../test/fixtures/demo-api";
import { renderRoute } from "../../../test/fixtures/route";
import { server } from "../../../test/setup/server";

vi.mock("next/navigation", async () => (await import("../../../test/fixtures/route")).navigationModule);

const TITLE = "Τελικό σχέδιο σύμβασης εκτελούντος — εργαστήριο αναλύσεων";

describe("step row failures", () => {
  it("keeps a failed +15′ on the row after a later click succeeds, and drops it when the same amount is recorded", async () => {
    installDemoApi();
    const path = `${API}/actions/${ids.action(actionByTitle(TITLE).id)}/quick-time`;
    let calls = 0;
    server.use(
      http.post(path, () => {
        calls += 1;
        return calls === 1 ? HttpResponse.json({ code: "internal" }, { status: 500 }) : undefined;
      }),
    );
    await renderRoute("/today");
    const quick15 = await screen.findByRole("button", { name: `Καταγραφή 15 λεπτών: ${TITLE}` });
    const quick30 = screen.getByRole("button", { name: `Καταγραφή 30 λεπτών: ${TITLE}` });

    await userEvent.click(quick15);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("15′");

    // A second click of another amount succeeds: its toast must not hide the failure.
    await userEvent.click(quick30);
    await waitFor(() => expect(screen.getByText("καταγράφηκαν 30′ σήμερα")).toBeInTheDocument());
    expect(screen.getByRole("alert")).toHaveTextContent("15′");

    // The same amount recorded later clears its own failure.
    await userEvent.click(quick15);
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("shows every failed amount of one row and lets the user dismiss them", async () => {
    installDemoApi();
    const path = `${API}/actions/${ids.action(actionByTitle(TITLE).id)}/quick-time`;
    server.use(http.post(path, () => HttpResponse.json({ code: "internal" }, { status: 500 })));
    await renderRoute("/today");
    await userEvent.click(await screen.findByRole("button", { name: `Καταγραφή 15 λεπτών: ${TITLE}` }));
    await screen.findByRole("alert");
    await userEvent.click(screen.getByRole("button", { name: `Καταγραφή 30 λεπτών: ${TITLE}` }));
    await waitFor(() => expect(screen.getAllByRole("alert").map((a) => a.textContent).join(" ")).toMatch(/15′.*30′|30′.*15′/));

    const alerts = screen.getAllByRole("alert");
    await userEvent.click(within(alerts[0] as HTMLElement).getByRole("button", { name: "Κλείσιμο" }));
    await waitFor(() => expect(screen.getAllByRole("alert")).toHaveLength(1));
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
