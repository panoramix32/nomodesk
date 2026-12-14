import { ApiError } from "@nomodesk/api-client";
import { useQuery } from "@tanstack/react-query";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { messages } from "@/i18n/messages";
import { renderWithProviders } from "../../../test/setup/render";
import { QueryBoundary } from "./QueryBoundary";

function Probe({ load, empty }: { load: () => Promise<string[]>; empty?: boolean }) {
  const query = useQuery({ queryKey: ["probe"], queryFn: load });
  return (
    <QueryBoundary
      query={query}
      {...(empty ? { empty: (rows: string[]) => rows.length === 0 } : {})}
      emptyState={<p>nothing here</p>}
    >
      {(rows) => (
        <ul>
          {rows.map((row) => (
            <li key={row}>{row}</li>
          ))}
        </ul>
      )}
    </QueryBoundary>
  );
}

describe("QueryBoundary", () => {
  it("shows a busy skeleton and no empty message while the request is pending", () => {
    renderWithProviders(<Probe empty load={() => new Promise(() => {})} />);
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByText("nothing here")).toBeNull();
  });

  it("shows the content once loaded", async () => {
    renderWithProviders(<Probe load={async () => ["one", "two"]} />);
    expect(await screen.findByText("two")).toBeInTheDocument();
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it("shows the empty state only for a loaded empty answer", async () => {
    renderWithProviders(<Probe empty load={async () => []} />);
    expect(await screen.findByText("nothing here")).toBeInTheDocument();
  });

  it("shows the request id of a failure and asks again on retry", async () => {
    let calls = 0;
    const load = async () => {
      calls += 1;
      if (calls === 1)
        throw new ApiError({ status: 500, code: "internal", requestId: "req-123", title: "stack detail" });
      return ["recovered"];
    };
    renderWithProviders(<Probe load={load} />);
    expect(await screen.findByText(/req-123/)).toBeInTheDocument();
    expect(screen.getByText(messages.errors.codes.internal)).toBeInTheDocument();
    expect(screen.queryByText(/stack detail/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: messages.errors.retry }));
    await waitFor(() => expect(screen.getByText("recovered")).toBeInTheDocument());
    expect(calls).toBe(2);
  });
});
