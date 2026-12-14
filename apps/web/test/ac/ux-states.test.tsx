// Wave 0 acceptance: error boundary and the loading / error states of QueryBoundary, rendered with the Greek catalogue.
import { ApiError } from "@nomodesk/api-client";
import { useQuery } from "@tanstack/react-query";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { Component, type ErrorInfo, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import RouteError from "@/app/error";
import { QueryBoundary } from "@/components/ui";
import { renderWithProviders } from "../setup/render";
import { server } from "../setup/server";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: () => {}, replace: () => {} }) }));

const SECRET_MESSAGE = "boom select * from secret_table";

function ExplodingMatterScreen(): ReactNode {
  throw new Error(SECRET_MESSAGE);
}

/** Stands in for the framework: catches the render error and hands it, with a reset, to the route's error screen. */
class Catcher extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(_error: Error, _info: ErrorInfo) {}
  render() {
    return this.state.error ? (
      <RouteError error={this.state.error} reset={() => this.setState({ error: null })} />
    ) : (
      this.props.children
    );
  }
}

describe("UX-2: error boundary", () => {
  it("AC-UX-2: a render error shows the Greek message and a retry button, without stack or component name", () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    renderWithProviders(
      <Catcher>
        <ExplodingMatterScreen />
      </Catcher>,
    );
    quiet.mockRestore();
    expect(screen.getByText("Κάτι πήγε στραβά")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Δοκιμάστε ξανά" })).toBeInTheDocument();
    const text = document.body.textContent ?? "";
    expect(text).not.toContain("ExplodingMatterScreen");
    expect(text).not.toContain("secret_table");
    expect(text).not.toMatch(/\bat\s+\S+\s*\(|\.tsx?:\d+|Error:/);
  });
});

function Probe({ onRequest, endpoint }: { onRequest: () => void; endpoint: string }) {
  const query = useQuery({
    queryKey: ["ac-probe", endpoint],
    queryFn: async () => {
      const response = await fetch(`http://api.test${endpoint}`);
      if (!response.ok) throw await ApiError.fromResponse(response);
      onRequest();
      return (await response.json()) as string[];
    },
  });
  return (
    <QueryBoundary query={query} empty={(rows) => rows.length === 0} emptyState={<p>Δεν υπάρχουν εγγραφές</p>}>
      {(rows) => <ul>{rows.map((r) => <li key={r}>{r}</li>)}</ul>}
    </QueryBoundary>
  );
}

describe("AC-UX-3: QueryBoundary while pending", () => {
  it("AC-UX-3: shows an aria-busy skeleton and no empty message while the request is pending", async () => {
    server.use(http.get("http://api.test/pending", () => new Promise(() => {})));
    renderWithProviders(<Probe endpoint="/pending" onRequest={() => {}} />);
    await waitFor(() => expect(document.querySelector('[aria-busy="true"]')).not.toBeNull());
    expect(screen.queryByText("Δεν υπάρχουν εγγραφές")).toBeNull();
  });
});

describe("AC-UX-4: QueryBoundary after a failed request", () => {
  it("AC-UX-4: the error state shows request id req-123 and the retry button sends the request again", async () => {
    let calls = 0;
    server.use(
      http.get("http://api.test/flaky", () => {
        calls += 1;
        if (calls === 1) {
          return HttpResponse.json(
            { type: "about:blank", title: "Internal", status: 500, code: "internal", requestId: "req-123" },
            { status: 500, headers: { "content-type": "application/problem+json" } },
          );
        }
        return HttpResponse.json(["ok-row"]);
      }),
    );
    renderWithProviders(<Probe endpoint="/flaky" onRequest={() => {}} />);
    expect(await screen.findByText(/req-123/)).toBeInTheDocument();
    expect(calls).toBe(1);
    await userEvent.click(screen.getByRole("button", { name: "Δοκιμάστε ξανά" }));
    await waitFor(() => expect(calls).toBe(2));
    expect(await screen.findByText("ok-row")).toBeInTheDocument();
  });
});
