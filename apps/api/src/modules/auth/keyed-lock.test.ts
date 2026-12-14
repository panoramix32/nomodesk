import { describe, expect, it } from "vitest";
import { createKeyedLock } from "./keyed-lock.js";

const tick = () => new Promise((resolve) => setTimeout(resolve, 1));

describe("keyed lock", () => {
  it("runs work on one key one at a time, in arrival order", async () => {
    const lock = createKeyedLock();
    const events: string[] = [];
    let inside = 0;
    let maxInside = 0;
    await Promise.all(
      [1, 2, 3, 4].map((n) =>
        lock("k", async () => {
          inside += 1;
          maxInside = Math.max(maxInside, inside);
          events.push(`start ${n}`);
          await tick();
          events.push(`end ${n}`);
          inside -= 1;
        }),
      ),
    );
    expect(maxInside).toBe(1);
    expect(events).toEqual(["start 1", "end 1", "start 2", "end 2", "start 3", "end 3", "start 4", "end 4"]);
    expect(lock.size()).toBe(0);
  });

  it("lets different keys run at the same time", async () => {
    const lock = createKeyedLock();
    let inside = 0;
    let maxInside = 0;
    await Promise.all(
      ["a", "b", "c"].map((key) =>
        lock(key, async () => {
          inside += 1;
          maxInside = Math.max(maxInside, inside);
          await tick();
          inside -= 1;
        }),
      ),
    );
    expect(maxInside).toBe(3);
  });

  it("a failing holder releases the key and its error reaches only its caller", async () => {
    const lock = createKeyedLock();
    const failing = lock("k", async () => {
      await tick();
      throw new Error("boom");
    });
    const next = lock("k", async () => "ran");
    await expect(failing).rejects.toThrow("boom");
    await expect(next).resolves.toBe("ran");
    expect(lock.size()).toBe(0);
  });
});
