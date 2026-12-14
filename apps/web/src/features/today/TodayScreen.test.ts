// Builder tests of the Σήμερα screen: behaviours around the acceptance rows (pending clicks, empty office, business date).
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { installDemoApi, ids, actionByTitle, API } from "../../../test/fixtures/demo-api";
import { renderRoute } from "../../../test/fixtures/route";
import { server } from "../../../test/setup/server";

vi.mock("next/navigation", async () => (await import("../../../test/fixtures/route")).navigationModule);

const TITLE = "Τελικό σχέδιο σύμβασης εκτελούντος — εργαστήριο αναλύσεων";

describe("Σήμερα screen", () => {
  it("sends one request per click on +15′ and shows the minutes the server counted", async () => {
    const api = installDemoApi();
    await renderRoute("/today");
    const button = await screen.findByRole("button", { name: `Καταγραφή 15 λεπτών: ${TITLE}` });
    await userEvent.click(button);
    await userEvent.click(button);

    const path = `POST /actions/${ids.action(actionByTitle(TITLE).id)}/quick-time`;
    await waitFor(() => expect(api.writes().filter((w) => w === path)).toHaveLength(2));
    await waitFor(() => expect(screen.getByText("καταγράφηκαν 30′ σήμερα")).toBeInTheDocument());
    expect(screen.queryByText("καταγράφηκαν 45′ σήμερα")).toBeNull();
  });

  it("shows each section's own empty text and the log panel when the office has no open step", async () => {
    installDemoApi();
    server.use(
      http.get(`${API}/today`, () =>
        HttpResponse.json({
          date: "2026-12-14",
          scope: "office",
          overdue: [],
          today: [],
          upcoming: [],
          logged: { events: [], myMinutes: 0, officeMinutes: 0 },
        }),
      ),
    );
    await renderRoute("/today");
    expect(await screen.findByText("Κανένα εκπρόθεσμο βήμα.")).toBeInTheDocument();
    expect(screen.getByText("Τίποτα για σήμερα.")).toBeInTheDocument();
    expect(screen.getByText("Τίποτα προγραμματισμένο.")).toBeInTheDocument();
    expect(screen.getByText("Τίποτα ακόμη.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /^Επόμενες 4 ημέρες\s*0$/ })).toBeInTheDocument();
  });

  it("writes the date of the answer in the title, whatever the browser clock says", async () => {
    installDemoApi();
    server.use(
      http.get(`${API}/today`, () =>
        HttpResponse.json({
          date: "2027-01-01",
          scope: "office",
          overdue: [],
          today: [],
          upcoming: [],
          logged: { events: [], myMinutes: 0, officeMinutes: 0 },
        }),
      ),
    );
    await renderRoute("/today");
    expect(await screen.findByRole("heading", { level: 1, name: /Παρασκευή 1 Ιανουαρίου 2027/ })).toBeInTheDocument();
  });

  it("shows a retryable error state, not an empty page, when the answer fails", async () => {
    installDemoApi();
    server.use(http.get(`${API}/today`, () => HttpResponse.json({ code: "internal" }, { status: 500 })));
    await renderRoute("/today");
    expect(await screen.findByRole("button", { name: "Δοκιμάστε ξανά" })).toBeInTheDocument();
    expect(screen.queryByText("Τίποτα για σήμερα.")).toBeNull();
  });
});
