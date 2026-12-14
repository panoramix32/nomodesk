import { ApiError } from "@nomodesk/api-client";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";
import { renderWithProviders } from "../../test/setup/render";
import RouteError from "./error";

vi.mock("next/navigation", () => ({ usePathname: () => "/x" }));

describe("route error page", () => {
  it("shows the title and retry and none of the exception details", async () => {
    const reset = vi.fn();
    const error = Object.assign(new Error("secret stack detail in Component"), { digest: "dg-1" });
    renderWithProviders(<RouteError error={error} reset={reset} />);
    expect(screen.getByRole("heading", { level: 1, name: messages.errors.title })).toBeInTheDocument();
    expect(screen.queryByText(/secret stack detail/)).toBeNull();
    expect(screen.queryByText(/Component/)).toBeNull();
    expect(screen.getByText(/dg-1/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: messages.errors.retry }));
    expect(reset).toHaveBeenCalled();
  });

  it("shows the request id of a failed API call", () => {
    const error = new ApiError({ status: 500, code: "internal", requestId: "req-55" });
    renderWithProviders(<RouteError error={error} reset={() => {}} />);
    expect(screen.getByText(/req-55/)).toBeInTheDocument();
  });
});
