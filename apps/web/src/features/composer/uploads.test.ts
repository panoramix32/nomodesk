import { ApiError } from "@nomodesk/api-client";
import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const upload = vi.fn<(eventId: string, file: File) => Promise<unknown>>();
vi.mock("@/lib/api", () => ({ api: { uploadAttachment: (eventId: string, file: File) => upload(eventId, file) } }));

import { ME_QUERY_KEY } from "@/lib/me";
import { resetUnloadGuard, unloadGuardActive } from "./unloadGuard";
import { reasonKey, retryUpload, startUploads, uploadsOf } from "./uploads";

const file = (name: string) => new File(["x"], name, { type: "application/pdf" });
const refusal = (code: string, status: number) => new ApiError({ status, code, requestId: "r1" });

let client: QueryClient;
beforeEach(() => {
  upload.mockReset();
  client = new QueryClient();
  client.setQueryData(ME_QUERY_KEY, { person: { id: "p1" } });
  resetUnloadGuard();
});

describe("uploads", () => {
  it("sends the files one after the other, in order, and leaves nothing behind", async () => {
    const order: string[] = [];
    let running = 0;
    let most = 0;
    upload.mockImplementation(async (_eventId, f) => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      order.push(f.name);
      running -= 1;
      return {};
    });
    await startUploads(client, "e1", "m1", [file("a.pdf"), file("b.pdf"), file("c.pdf")]);
    expect(order).toEqual(["a.pdf", "b.pdf", "c.pdf"]);
    expect(most).toBe(1);
    expect(uploadsOf(client).get("e1")).toHaveLength(0);
  });

  it("keeps a failed file on its entry with its code, and goes on with the next one", async () => {
    upload.mockRejectedValueOnce(refusal("upload.unsupported-type", 415)).mockResolvedValueOnce({});
    await startUploads(client, "e1", "m1", [file("a.pdf"), file("b.pdf")]);
    const left = uploadsOf(client).get("e1");
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({ state: "failed", code: "upload.unsupported-type" });
    expect(left[0]?.file.name).toBe("a.pdf");
    expect(upload).toHaveBeenCalledTimes(2);
  });

  it("marks the rest failed without a request after a code that would fail them all", async () => {
    upload.mockRejectedValueOnce(refusal("storage.unavailable", 503));
    await startUploads(client, "e1", "m1", [file("a.pdf"), file("b.pdf"), file("c.pdf")]);
    expect(upload).toHaveBeenCalledTimes(1);
    expect(
      uploadsOf(client)
        .get("e1")
        .map((item) => [item.state, item.code]),
    ).toEqual([
      ["failed", "storage.unavailable"],
      ["failed", "storage.unavailable"],
      ["failed", "storage.unavailable"],
    ]);
  });

  it("treats a network failure as a failure with its own code", async () => {
    upload.mockRejectedValueOnce(new TypeError("fetch failed"));
    await startUploads(client, "e1", "m1", [file("a.pdf")]);
    expect(uploadsOf(client).get("e1")[0]?.code).toBe("network.unreachable");
  });

  it("retries one failed file, removes it when it goes up, and ignores a retry while it is on its way", async () => {
    upload.mockRejectedValueOnce(refusal("rate-limited", 429));
    await startUploads(client, "e1", "m1", [file("a.pdf")]);
    const id = uploadsOf(client).get("e1")[0]?.id as string;

    let release: () => void = () => {};
    upload.mockImplementationOnce(() => new Promise((resolve) => (release = () => resolve({}))));
    const first = retryUpload(client, "e1", id);
    expect(uploadsOf(client).get("e1")[0]?.state).toBe("uploading");
    await retryUpload(client, "e1", id);
    expect(upload).toHaveBeenCalledTimes(2);
    release();
    await first;
    expect(uploadsOf(client).get("e1")).toHaveLength(0);
  });

  it("keeps a failed file through a second failure and drops it when the user gives it up", async () => {
    upload.mockRejectedValue(refusal("upload.too-large", 413));
    await startUploads(client, "e1", "m1", [file("a.pdf")]);
    const id = uploadsOf(client).get("e1")[0]?.id as string;
    await retryUpload(client, "e1", id);
    expect(uploadsOf(client).get("e1")[0]).toMatchObject({ state: "failed", code: "upload.too-large" });
    uploadsOf(client).remove("e1", id);
    expect(uploadsOf(client).get("e1")).toHaveLength(0);
  });

  it("forgets the files of a deleted entry", async () => {
    upload.mockRejectedValue(refusal("upload.too-large", 413));
    await startUploads(client, "e1", "m1", [file("a.pdf")]);
    uploadsOf(client).clear("e1");
    expect(uploadsOf(client).get("e1")).toHaveLength(0);
  });

  it("refreshes the entry's screens after each file", async () => {
    const spy = vi.spyOn(client, "invalidateQueries");
    upload.mockResolvedValue({});
    await startUploads(client, "e1", "m1", [file("a.pdf"), file("b.pdf")]);
    const keys = spy.mock.calls.map((call) => JSON.stringify(call[0]?.queryKey));
    expect(keys.filter((key) => key === JSON.stringify(["timeline", "m1"]))).toHaveLength(2);
    expect(keys).toContain(JSON.stringify(["matter", "m1"]));
    expect(keys).toContain(JSON.stringify(["today"]));
    expect(keys).toContain(JSON.stringify(["register"]));
  });
});

describe("reasonKey", () => {
  it("turns a problem code into its catalogue key", () => {
    expect(reasonKey("upload.too-large")).toBe("upload_too_large");
    expect(reasonKey(null)).toBe("generic");
  });

  it("drops the queue and lets go of the unload guard when the signed-in person changes", async () => {
    upload.mockImplementation(() => new Promise(() => {}));
    void startUploads(client, "e1", "m1", [file("a.pdf"), file("b.pdf")]);
    expect(unloadGuardActive()).toBe(true);
    expect(uploadsOf(client).get("e1")).toHaveLength(2);
    client.setQueryData(ME_QUERY_KEY, { person: { id: "p2" } });
    expect(uploadsOf(client).get("e1")).toHaveLength(0);
    expect(unloadGuardActive()).toBe(false);
  });

  it("sends nothing when no person is signed in, and stamps each file with who chose it", async () => {
    upload.mockResolvedValue({});
    const alone = new QueryClient();
    await startUploads(alone, "e1", "m1", [file("a.pdf")]);
    expect(upload).not.toHaveBeenCalled();
    upload.mockImplementation(() => new Promise(() => {}));
    void startUploads(client, "e2", "m1", [file("b.pdf")]);
    expect(uploadsOf(client).get("e2")[0]?.owner).toBe("p1");
  });
});
