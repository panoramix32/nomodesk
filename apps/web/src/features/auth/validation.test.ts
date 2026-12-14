import { describe, expect, it } from "vitest";
import { hasErrors, validateEmail, validateNewPassword, validateSignIn } from "./validation";

describe("validateSignIn", () => {
  it("asks for both fields when they are empty", () => {
    expect(validateSignIn({ email: "  ", password: "" })).toEqual({
      email: "emailRequired",
      password: "passwordRequired",
    });
  });

  it("refuses an address that is not an email", () => {
    expect(validateSignIn({ email: "maria", password: "x" })).toEqual({ email: "emailInvalid" });
  });

  it("accepts a filled form and trims the email", () => {
    expect(validateSignIn({ email: " maria@office.example ", password: "x" })).toEqual({});
  });
});

describe("validateEmail", () => {
  it("reports empty, invalid and valid addresses", () => {
    expect(validateEmail("")).toBe("emailRequired");
    expect(validateEmail("a@")).toBe("emailInvalid");
    expect(validateEmail("a@b.example")).toBeUndefined();
  });
});

describe("validateNewPassword", () => {
  it("requires both entries", () => {
    expect(validateNewPassword("", "")).toEqual({ password: "required", repeat: "required" });
  });

  it("enforces 12 to 128 characters", () => {
    expect(validateNewPassword("short-pw", "short-pw").password).toBe("tooShort");
    expect(validateNewPassword("x".repeat(129), "x".repeat(129)).password).toBe("tooLong");
    expect(validateNewPassword("twelve-chars", "twelve-chars")).toEqual({});
  });

  it("reports a mismatch only when the first entry is acceptable", () => {
    expect(validateNewPassword("twelve-chars", "twelve-charz")).toEqual({ repeat: "mismatch" });
    expect(validateNewPassword("short", "other")).toEqual({ password: "tooShort" });
  });
});

describe("hasErrors", () => {
  it("is true only when a key holds a value", () => {
    expect(hasErrors({})).toBe(false);
    expect(hasErrors({ email: undefined })).toBe(false);
    expect(hasErrors({ email: "emailRequired" })).toBe(true);
  });
});
