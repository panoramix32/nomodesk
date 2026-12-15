import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { formatDateLong } from "@nomodesk/shared";
import { http, HttpResponse } from "msw";
import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";
import { RegisterScreen } from "./RegisterScreen";
import { CATEGORIES, MATTERS } from "../../../test/fixtures/demo-data";
import { API, installDemoApi, registerResponse } from "../../../test/fixtures/demo-api";
import { renderWithProviders } from "../../../test/setup/render";
import { server } from "../../../test/setup/server";

vi.mock("next/navigation", async () => (await import("../../../test/fixtures/route")).navigationModule);

describe("RegisterScreen", () => {
  it("shows the empty text, not a blank column, for a category without an active matter", async () => {
    installDemoApi();
    const unused = CATEGORIES.find((c) => !MATTERS.some((m) => m.status === "active" && m.cat === c.id));
    expect(unused, "the demo seed has a category without an active matter").toBeDefined();
    renderWithProviders(<RegisterScreen />);
    await userEvent.click(await screen.findByRole("button", { name: new RegExp(`^${unused!.name}\\s*0$`) }));
    expect(await screen.findByText(messages.register.empty.category)).toBeInTheDocument();
    expect(screen.queryAllByRole("heading", { level: 2 }).map((h) => h.textContent)).not.toContain(unused!.name);
  });

  it("keeps the previous list on screen while the next grouping loads", async () => {
    installDemoApi();
    renderWithProviders(<RegisterScreen />);
    const code = MATTERS.find((m) => m.status === "active")!.code;
    await screen.findAllByText(code);
    await userEvent.click(screen.getByRole("button", { name: messages.register.groupBy.category }));
    expect(screen.queryByTestId("skeleton")).toBeNull();
    await waitFor(() => expect(screen.getAllByRole("heading", { name: /^§/ }).length).toBeGreaterThan(0));
  });
});

describe("RegisterScreen slots", () => {
  it("renders the actions beside the grouping toggle and nothing when none is given", async () => {
    installDemoApi();
    const first = renderWithProviders(<RegisterScreen actions={<button type="button">slot-actions</button>} />);
    const button = await screen.findByRole("button", { name: "slot-actions" });
    const toggle = screen.getByRole("group", { name: messages.register.groupBy.label });
    expect(button.parentElement).toBe(toggle.parentElement);
    first.unmount();

    renderWithProviders(<RegisterScreen />);
    await screen.findAllByText(MATTERS.find((m) => m.status === "active")!.code);
    expect(screen.queryByRole("button", { name: "slot-actions" })).toBeNull();
  });

  it("renders the empty action inside the empty state and in no other place", async () => {
    installDemoApi();
    const answer = registerResponse();
    server.use(http.get(`${API}/register`, () => HttpResponse.json({ ...answer, groups: [], clientsWithoutActiveMatter: [] })));
    renderWithProviders(<RegisterScreen emptyAction={<a href="/somewhere">slot-empty</a>} />);
    const link = await screen.findByRole("link", { name: "slot-empty" });
    expect(link.closest(".emptybox")).not.toBeNull();
    expect(screen.getAllByRole("link", { name: "slot-empty" })).toHaveLength(1);
  });

  it("shows the date and the due counts of the answer in the kicker, as given", async () => {
    installDemoApi();
    const answer = registerResponse();
    server.use(http.get(`${API}/register`, () => HttpResponse.json({ ...answer, dueCounts: { overdue: 1, today: 1 } })));
    const { container } = renderWithProviders(<RegisterScreen />);
    await waitFor(() => expect(container.querySelector(".kicker")?.textContent).toContain(formatDateLong(answer.businessDate)));
    expect(container.querySelector(".kicker a")?.textContent).toBe(
      createTranslator({ locale: "el", messages, namespace: "register" })("kicker.steps", { today: 1, late: 1 }),
    );
  });
});
