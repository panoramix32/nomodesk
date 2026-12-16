import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { messages } from "@/i18n/messages";
import { renderWithProviders } from "../../../test/setup/render";
import { NoCategories } from "./NoCategories";

const copy = messages.newMatter.noCategories;

describe("NoCategories", () => {
  it("shows the notice and nothing role-specific while the role is unknown", () => {
    renderWithProviders(<NoCategories admin={undefined} />);
    expect(screen.getByText(copy.notice)).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByText(copy.askAdmin)).toBeNull();
  });

  it("offers an administrator the link to Categories", () => {
    renderWithProviders(<NoCategories admin />);
    expect(screen.getByRole("link", { name: copy.adminLink })).toHaveAttribute("href", "/settings/categories");
    expect(screen.queryByText(copy.askAdmin)).toBeNull();
  });

  it("tells anyone else to ask an administrator, with no link", () => {
    renderWithProviders(<NoCategories admin={false} />);
    expect(screen.getByText(copy.askAdmin)).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
