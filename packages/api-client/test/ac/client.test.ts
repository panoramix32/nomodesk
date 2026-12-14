// Wave 0 acceptance test of the typed API client: a problem+json answer becomes an ApiError (SPEC 5).
import { describe, expect, it, vi } from "vitest";
import { ApiError, createApiClient } from "@nomodesk/api-client";

describe("AC-CONTRACT-2: the typed API client", () => {
  it("AC-CONTRACT-2: a 409 problem+json rejects with an ApiError carrying status, code and requestId, sent with credentials", async () => {
    const problem = {
      type: "https://nomodesk.example/problems/matter.archived",
      title: "Matter is archived",
      status: 409,
      code: "matter.archived",
      requestId: "req-test-409",
    };
    const stub = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(JSON.stringify(problem), {
          status: 409,
          headers: { "content-type": "application/problem+json" },
        }),
    );
    const client = createApiClient({ baseUrl: "http://api.test", fetch: stub as unknown as typeof fetch });

    const failure = await client
      .request("matterArchive", { params: { matterId: "00000000-0000-4000-8000-000000000001" } })
      .then(
        () => null,
        (error: unknown) => error,
      );

    expect(failure).toBeInstanceOf(ApiError);
    const error = failure as ApiError;
    expect(error.status).toBe(409);
    expect(error.code).toBe("matter.archived");
    expect(error.requestId).toBe("req-test-409");

    expect(stub).toHaveBeenCalledTimes(1);
    const init = stub.mock.calls[0]?.[1];
    expect(init?.credentials).toBe("include");
  });
});
