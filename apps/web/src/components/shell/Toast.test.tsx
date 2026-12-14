import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../test/setup/render";
import { useAnnounce, useToast } from "./Toast";

function Harness({ onAction }: { onAction?: () => void }) {
  const toast = useToast();
  const announce = useAnnounce();
  return (
    <>
      <button type="button" onClick={() => toast.show("saved")}>
        plain
      </button>
      <button type="button" onClick={() => toast.show("removed", { label: "undo", onAction: onAction ?? (() => {}) })}>
        withAction
      </button>
      <button type="button" onClick={() => announce("moved to 2")}>
        speak
      </button>
    </>
  );
}

afterEach(() => vi.useRealTimers());

describe("toast and live region", () => {
  it("shows a message and removes it after a few seconds", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderWithProviders(<Harness />);
    await userEvent
      .setup({ advanceTimers: vi.advanceTimersByTime })
      .click(screen.getByRole("button", { name: "plain" }));
    expect(screen.getByText("saved")).toBeInTheDocument();
    act(() => void vi.advanceTimersByTime(5100));
    expect(screen.queryByText("saved")).toBeNull();
  });

  it("runs the action once and dismisses the toast", async () => {
    const onAction = vi.fn();
    renderWithProviders(<Harness onAction={onAction} />);
    await userEvent.click(screen.getByRole("button", { name: "withAction" }));
    await userEvent.click(screen.getByRole("button", { name: "undo" }));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("removed")).toBeNull();
  });

  it("speaks an announcement through the live region", async () => {
    renderWithProviders(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "speak" }));
    expect(await screen.findByText("moved to 2")).toBeInTheDocument();
    expect(screen.getByTestId("live-region")).toHaveTextContent("moved to 2");
  });

  it("does nothing, and does not throw, outside a provider", async () => {
    const { render } = await import("@testing-library/react");
    render(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "plain" }));
    expect(screen.queryByText("saved")).toBeNull();
  });
});
