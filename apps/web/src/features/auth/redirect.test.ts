import { describe, expect, it } from "vitest";
import { postSignInPath, safeNext } from "./redirect";

describe("safeNext", () => {
  it.each([
    ["/matters/0b6f", "/matters/0b6f"],
    ["/register?groupBy=category", "/register?groupBy=category"],
    ["/today#logged", "/today#logged"],
    ["/clients/abc?x=%2F%2Fevil.example", "/clients/abc?x=%2F%2Fevil.example"],
  ])("keeps the same-origin path %s", (input, expected) => {
    expect(safeNext(input)).toBe(expected);
  });

  it.each([
    [null],
    [undefined],
    [""],
    ["today"],
    ["https://evil.example/today"],
    ["//evil.example/today"],
    ["/\\evil.example"],
    ["/\t/evil.example"],
    ["/ /evil.example"],
    ["/today\nfoo"],
    ["javascript:alert(1)"],
    ["/signin?next=/today"],
    ["/forgot-password"],
    ["/reset-password?token=x"],
    [`/${"a".repeat(2100)}`],
  ])("refuses %s", (input) => {
    expect(safeNext(input)).toBeNull();
  });
});

describe("postSignInPath", () => {
  it("sends a first login to the ready screen whatever next says", () => {
    expect(postSignInPath(true, "/matters/1")).toBe("/ready");
  });

  it("follows a safe next on a later login", () => {
    expect(postSignInPath(false, "/matters/1")).toBe("/matters/1");
  });

  it("falls back to the Today screen without a usable next", () => {
    expect(postSignInPath(false, null)).toBe("/today");
    expect(postSignInPath(false, "//evil.example")).toBe("/today");
  });
});
