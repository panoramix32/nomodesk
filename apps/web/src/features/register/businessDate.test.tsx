// The business date belongs to the API clock: with GET /today unknown, failed or answered, the register and the client
// card never take it from the browser. The system time is pinned far from the fixture day so a leak would show.
import { formatDateLong, formatDate } from "@nomodesk/shared";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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
const TODAY_WORD = messages.register.due.today;
const TOMORROW_WORD = messages.register.due.tomorrow;
const NOTICE = messages.register.dateUnavailable.text;
const OVERDUE_STEP_DUE = "2026-12-11";

const pending = () => http.get(`${API}/today`, () => new Promise<never>(() => {}));
const failing = () =>
  http.get(`${API}/today`, () =>
    HttpResponse.json(
      { type: "about:blank", title: "x", status: 500, code: "internal.error" },
      { status: 500, headers: { "content-type": "application/problem+json" } },
    ),
  );

afterEach(() => vi.useRealTimers());

function pinSystemTime() {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${SYSTEM_DAY}T10:00:00+02:00`));
}

const activeCode = () => MATTERS.find((m) => m.status === "active")!.code;

describe("business date on the register", () => {
  it("writes no date-relative wording and no kicker date while GET /today is pending", async () => {
    installDemoApi();
    server.use(pending());
    pinSystemTime();
    const { container } = renderWithProviders(<RegisterScreen />);
    await screen.findAllByText(activeCode());
    const text = container.textContent ?? "";
    expect(text).not.toContain(LATE);
    expect(text).not.toContain(TODAY_WORD);
    expect(text).not.toContain(TOMORROW_WORD);
    expect(text).not.toContain(formatDateLong(SYSTEM_DAY));
    expect(text).toContain(formatDate(OVERDUE_STEP_DUE));
    expect(screen.queryByText(NOTICE)).toBeNull();
  });

  it("writes plain dates and one notice with a retry when GET /today failed, and recovers on retry", async () => {
    installDemoApi();
    server.use(failing());
    pinSystemTime();
    const { container } = renderWithProviders(<RegisterScreen />);
    expect(await screen.findByText(NOTICE)).toBeInTheDocument();
    expect(screen.getAllByText(NOTICE)).toHaveLength(1);
    await screen.findAllByText(activeCode());
    expect(container.textContent).not.toContain(LATE);
    expect(container.textContent).not.toContain(formatDateLong(SYSTEM_DAY));

    installDemoApi();
    await userEvent.click(screen.getByRole("button", { name: messages.common.retry }));
    await waitFor(() => expect(screen.queryByText(NOTICE)).toBeNull());
    await waitFor(() => expect(container.textContent).toContain(LATE));
  });

  it("follows the date of the API answer, not the system date", async () => {
    installDemoApi();
    pinSystemTime();
    const { container } = renderWithProviders(<RegisterScreen />);
    await waitFor(() => expect(container.textContent).toContain(formatDateLong("2026-12-14")));
    expect(container.textContent).toContain(LATE);
    expect(container.textContent).not.toContain(formatDateLong(SYSTEM_DAY));
  });
});

describe("business date on the client card", () => {
  it("waits for the business date and states no overdue claim while GET /today is pending", async () => {
    const api = installDemoApi();
    server.use(pending());
    pinSystemTime();
    const { container } = renderWithProviders(<ClientCard clientId={ids.client("c1")} />);
    await waitFor(() =>
      expect(api.calls).toContainEqual(expect.objectContaining({ method: "GET", path: `/clients/${ids.client("c1")}`, status: 200 })),
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    const text = container.textContent ?? "";
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(text).not.toContain(LATE);
    expect(text).not.toContain(TODAY_WORD);
    expect(text).not.toContain(TOMORROW_WORD);
  });

  it("writes plain dates and the notice when GET /today failed", async () => {
    installDemoApi();
    server.use(failing());
    pinSystemTime();
    const { container } = renderWithProviders(<ClientCard clientId={ids.client("c1")} />);
    expect(await screen.findByText(NOTICE)).toBeInTheDocument();
    expect(container.textContent).not.toContain(LATE);
    expect(container.textContent).toContain(formatDate(OVERDUE_STEP_DUE));
  });

  it("words a step relative to the API date, whatever the system date says", async () => {
    installDemoApi();
    const base = (await (await fetch(`${API}/today`)).json()) as object;
    server.use(http.get(`${API}/today`, () => HttpResponse.json({ ...base, date: "2026-12-10" })));
    pinSystemTime();
    const { container } = renderWithProviders(<ClientCard clientId={ids.client("c1")} />);
    await screen.findByRole("heading", { level: 1 });
    await waitFor(() => expect(screen.queryByTestId("skeleton")).toBeNull());
    // The API says 10 Dec, so the step due on 11 Dec is due tomorrow, not overdue.
    expect(container.textContent).not.toContain(LATE);
    expect(container.textContent).toContain(TOMORROW_WORD);
  });
});
