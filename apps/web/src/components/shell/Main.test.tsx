import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";
import { renderWithProviders } from "../../../test/setup/render";
import { Main } from "./Main";
import { SkipLink } from "./SkipLink";

const navigation = vi.hoisted(() => ({ pathname: "/a" }));
vi.mock("next/navigation", () => ({ usePathname: () => navigation.pathname }));

describe("skip link and main", () => {
  it("is the first tab stop and moves focus to main on Enter", async () => {
    renderWithProviders(
      <>
        <SkipLink />
        <button type="button">other</button>
        <Main>text</Main>
      </>,
    );
    await userEvent.tab();
    const skip = screen.getByRole("link", { name: messages.common.skipToContent });
    expect(skip).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("main")).toHaveFocus();
  });

  it("moves focus to main when the path changes, but not on the first render", () => {
    navigation.pathname = "/a";
    const { rerender } = render(<Main>text</Main>);
    const main = screen.getByRole("main");
    expect(main).not.toHaveFocus();
    navigation.pathname = "/b";
    rerender(<Main>text</Main>);
    expect(main).toHaveFocus();
  });
});
