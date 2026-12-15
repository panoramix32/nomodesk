// The business date of the register and of the client card is the one in their own answer: GET /today is not requested, and the
// browser clock is never used. The system time is pinned far from the fixture day so a leak would show.
import { formatDate, formatDateLong } from "@nomodesk/shared";
import { screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";
import { ClientCard } from "@/features/client/ClientCard";
import { RegisterScreen } from "./RegisterScreen";
import { API, ids, installDemoApi } from "../../../test/fixtures/demo-api";
import { MATTERS } from "../../../test/fixtures/demo-data";
import { renderWithProviders } from "../../../test/setup/render";
import { server } from "../../../test/setup/server";

vi.mock("next/navigation", async () => (await import("../../../test/fixtures/route")).navigationModule);

const SYSTEM_DAY = "2030-03-01";
const LATE = messages.register.due.late.replace(" {date}", "");
const TOMORROW_WORD = messages.register.due.tomorrow;
const OVERDUE_STEP_DUE = "2026-12-11";

const hung = () => http.get(`${API}/today`, () => new Promise<never>(() => {}));

afterEach(() => vi.useRealTimers());

function pinSystemTime() {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${SYSTEM_DAY}T10:00:00+02:00`));
}

const activeCode = () => MATTERS.find((m) => m.status === "active")!.code;

describe("business date on the register", () => {
  it("follows the date of its own answer, not the system date, and never asks for GET /today", async () => {
    const api = installDemoApi();
    server.use(hung());
    pinSystemTime();
    const { container } = renderWithProviders(<RegisterScreen />);
    await waitFor(() => expect(container.textContent).toContain(formatDateLong("2026-12-14")));
    expect(container.textContent).toContain(LATE);
    expect(container.textContent).not.toContain(formatDateLong(SYSTEM_DAY));
    expect(api.calls.filter((call) => call.path === "/today")).toHaveLength(0);
    expect(container.querySelector(".notice, [role='alert']")).toBeNull();
  });

  it("keeps the kicker line empty, and writes no wording relative to a date, until the answer arrives", async () => {
    installDemoApi();
    pinSystemTime();
    const { container } = renderWithProviders(<RegisterScreen />);
    expect(container.textContent).not.toContain(LATE);
    expect(container.textContent).not.toContain(formatDateLong(SYSTEM_DAY));
    await screen.findAllByText(activeCode());
  });

  it("shows the error state with its own retry when the register itself fails", async () => {
    installDemoApi();
    server.use(
      http.get(`${API}/register`, () =>
        HttpResponse.json(
          { type: "about:blank", title: "x", status: 500, code: "internal.error" },
          { status: 500, headers: { "content-type": "application/problem+json" } },
        ),
      ),
    );
    renderWithProviders(<RegisterScreen />);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });
});

describe("business date on the client card", () => {
  it("paints once from its own answer while GET /today never answers", async () => {
    const api = installDemoApi();
    server.use(hung());
    pinSystemTime();
    const { container } = renderWithProviders(<ClientCard clientId={ids.client("c1")} />);
    await screen.findByRole("heading", { level: 1 });
    expect(container.textContent).toContain(`${LATE.trim()} ${formatDate(OVERDUE_STEP_DUE)}`);
    expect(api.calls.filter((call) => call.path === "/today")).toHaveLength(0);
    expect(container.querySelector(".notice, [role='alert']")).toBeNull();
  });

  it("words a step relative to the date of the card's answer, whatever the system date says", async () => {
    installDemoApi();
    const base = (await (await fetch(`${API}/clients/${ids.client("c1")}`)).json()) as object;
    server.use(http.get(`${API}/clients/:clientId`, () => HttpResponse.json({ ...base, businessDate: "2026-12-10" })));
    pinSystemTime();
    const { container } = renderWithProviders(<ClientCard clientId={ids.client("c1")} />);
    await screen.findByRole("heading", { level: 1 });
    // The answer says 10 Dec, so the step due on 11 Dec is due tomorrow, not overdue.
    expect(container.textContent).not.toContain(LATE);
    expect(container.textContent).toContain(TOMORROW_WORD);
  });
});
