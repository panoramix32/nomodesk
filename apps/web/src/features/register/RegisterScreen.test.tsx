import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";
import { RegisterScreen } from "./RegisterScreen";
import { CATEGORIES, MATTERS } from "../../../test/fixtures/demo-data";
import { installDemoApi } from "../../../test/fixtures/demo-api";
import { renderWithProviders } from "../../../test/setup/render";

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
