import { afterEach, describe, expect, it, vi } from "vitest";
import { isAppError } from "../../lib/problem.js";
import { createHashGate } from "./hash-gate.js";

/** A job that finishes when `finish()` is called. */
function deferred() {
  let finish!: (value: string) => void;
  let fail!: (error: Error) => void;
  const promise = new Promise<string>((resolve, reject) => {
    finish = resolve;
    fail = reject;
  });
  return { promise, finish, fail };
}

async function refusal(promise: Promise<unknown>) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(isAppError(error)).toBe(true);
  return error as { status: number; code: string; extra?: { retryAfter?: number } };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("hash gate", () => {
  it("runs at most `concurrency` jobs at once and starts a waiting one when a slot frees", async () => {
    const gate = createHashGate({ concurrency: 2, queue: 4, maxWaitMs: 10_000, retryAfterSeconds: 5 });
    const jobs = [deferred(), deferred(), deferred()];
    const started: number[] = [];
    const runs = jobs.map((job, i) =>
      gate.run(() => {
        started.push(i);
        return job.promise;
      }),
    );
    await Promise.resolve();
    expect(started).toEqual([0, 1]);
    expect(gate.active()).toBe(2);
    expect(gate.waiting()).toBe(1);

    jobs[0]!.finish("a");
    await expect(runs[0]).resolves.toBe("a");
    await Promise.resolve();
    expect(started).toEqual([0, 1, 2]);
    expect(gate.active()).toBe(2);
    expect(gate.waiting()).toBe(0);

    jobs[1]!.finish("b");
    jobs[2]!.finish("c");
    await expect(Promise.all(runs)).resolves.toEqual(["a", "b", "c"]);
    expect(gate.active()).toBe(0);
  });

  it("refuses at once with 429 rate-limited and Retry-After when every slot and the queue are taken", async () => {
    const gate = createHashGate({ concurrency: 1, queue: 1, maxWaitMs: 10_000, retryAfterSeconds: 7 });
    const job = deferred();
    const first = gate.run(() => job.promise);
    const second = gate.run(async () => "second");
    let ran = false;
    const third = gate.run(async () => {
      ran = true;
      return "third";
    });
    const error = await refusal(third);
    expect(error.status).toBe(429);
    expect(error.code).toBe("rate-limited");
    expect(error.extra?.retryAfter).toBe(7);
    expect(ran).toBe(false);
    job.finish("first");
    await expect(first).resolves.toBe("first");
    await expect(second).resolves.toBe("second");
  });

  it("refuses a job that waited maxWaitMs and never runs it", async () => {
    vi.useFakeTimers();
    const gate = createHashGate({ concurrency: 1, queue: 5, maxWaitMs: 1_000, retryAfterSeconds: 5 });
    const job = deferred();
    const first = gate.run(() => job.promise);
    let ran = false;
    const waiting = gate.run(async () => {
      ran = true;
    });
    const outcome = refusal(waiting);
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await outcome).status).toBe(429);
    expect(gate.waiting()).toBe(0);
    job.finish("done");
    await first;
    expect(ran).toBe(false);
    expect(gate.active()).toBe(0);
  });

  it("gives the slot back when a job throws", async () => {
    const gate = createHashGate({ concurrency: 1, queue: 0, maxWaitMs: 1_000, retryAfterSeconds: 5 });
    await expect(gate.run(async () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    expect(gate.active()).toBe(0);
    await expect(gate.run(async () => "next")).resolves.toBe("next");
  });

  it("refuses options that would disable the bound", () => {
    expect(() => createHashGate({ concurrency: 0, queue: 1, maxWaitMs: 1, retryAfterSeconds: 1 })).toThrow(RangeError);
    expect(() => createHashGate({ concurrency: 1, queue: -1, maxWaitMs: 1, retryAfterSeconds: 1 })).toThrow(RangeError);
    expect(() => createHashGate({ concurrency: 1, queue: 1, maxWaitMs: 0, retryAfterSeconds: 1 })).toThrow(RangeError);
  });
});
