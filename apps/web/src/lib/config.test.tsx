import { renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { TestProviders } from "../../test/setup/render";
import { server } from "../../test/setup/server";
import { API_URL } from "./api";
import { usePublicConfig } from "./config";
import { useMe } from "./me";

const wrapper = ({ children }: { children: ReactNode }) => <TestProviders>{children}</TestProviders>;

describe("API hooks", () => {
  it("reads the public flags from GET /config", async () => {
    server.use(
      http.get(`${API_URL}/config`, () => HttpResponse.json({ demoMode: true, mailEnabled: false, version: "1.2.3" })),
    );
    const { result } = renderHook(() => usePublicConfig(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual({ demoMode: true, mailEnabled: false, version: "1.2.3" });
  });

  it("reads the signed-in person from GET /me", async () => {
    server.use(
      http.get(`${API_URL}/me`, () =>
        HttpResponse.json({
          person: {
            id: "p1",
            fullName: "Test Person",
            initials: "TP",
            email: "t@example.test",
            role: "lawyer",
            isAdmin: true,
          },
          practice: { id: "pr1", name: "Practice" },
          firstLogin: true,
        }),
      ),
    );
    const { result } = renderHook(() => useMe(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.firstLogin).toBe(true);
  });
});
