import { afterEach, describe, expect, it } from "vitest";
import { holdUnloadGuard, resetUnloadGuard, unloadGuardActive } from "./unloadGuard";

afterEach(() => resetUnloadGuard());

const asked = (): boolean => {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

describe("unload guard", () => {
  it("asks only while somebody holds it, and counts holders", () => {
    expect(asked()).toBe(false);
    holdUnloadGuard("one", true);
    holdUnloadGuard("two", true);
    expect(asked()).toBe(true);
    holdUnloadGuard("one", false);
    expect(asked()).toBe(true);
    holdUnloadGuard("two", false);
    expect(asked()).toBe(false);
    expect(unloadGuardActive()).toBe(false);
  });

  it("holding twice with one id is one hold", () => {
    holdUnloadGuard("one", true);
    holdUnloadGuard("one", true);
    holdUnloadGuard("one", false);
    expect(asked()).toBe(false);
  });
});
