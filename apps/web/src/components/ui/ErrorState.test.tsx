import { ApiError } from "@nomodesk/api-client";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";
import { renderWithProviders } from "../../../test/setup/render";
import { ErrorState } from "./ErrorState";

describe("ErrorState", () => {
  it("shows the generic text for an exception and never its message", () => {
    renderWithProviders(<ErrorState error={new Error("secret stack detail")} />);
    expect(screen.getByRole("heading", { name: messages.errors.title })).toBeInTheDocument();
    expect(screen.getByText(messages.errors.generic)).toBeInTheDocument();
    expect(screen.queryByText(/secret stack detail/)).toBeNull();
  });

  it("chooses the sentence from the problem code and shows the request id", () => {
    const error = new ApiError({ status: 403, code: "auth.forbidden", requestId: "req-7" });
    renderWithProviders(<ErrorState error={error} />);
    expect(screen.getByText(messages.errors.codes.auth_forbidden)).toBeInTheDocument();
    expect(screen.getByText(messages.errors.requestId.replace("{id}", "req-7"))).toBeInTheDocument();
  });

  it("falls back to the generic text for a code the catalogue does not know", () => {
    renderWithProviders(<ErrorState error={new ApiError({ status: 418, code: "teapot.unknown", requestId: "" })} />);
    expect(screen.getByText(messages.errors.generic)).toBeInTheDocument();
  });

  it("shows the digest of a render error and calls retry", async () => {
    const retry = vi.fn();
    renderWithProviders(<ErrorState digest="d-42" onRetry={retry} />);
    expect(screen.getByText(/d-42/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: messages.errors.retry }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
