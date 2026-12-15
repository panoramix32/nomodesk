// Builder tests of the checks a category form makes before it asks the server.
import { describe, expect, it } from "vitest";
import { CATEGORY_NAME_MAX, checkGroup, checkName, cleanText } from "./form";

describe("the category form checks", () => {
  it("collapses white space and trims", () => {
    expect(cleanText("  Ναυτικό \t  δίκαιο ")).toBe("Ναυτικό δίκαιο");
  });

  it("asks for a name and a group, and refuses text beyond the limit", () => {
    expect(checkName("   ")).toBe("nameRequired");
    expect(checkName("Ναυτικό")).toBeNull();
    expect(checkName("α".repeat(CATEGORY_NAME_MAX))).toBeNull();
    expect(checkName("α".repeat(CATEGORY_NAME_MAX + 1))).toBe("nameTooLong");
    expect(checkGroup("")).toBe("groupRequired");
    expect(checkGroup("Εμπορικό")).toBeNull();
    expect(checkGroup("α".repeat(CATEGORY_NAME_MAX + 1))).toBe("groupTooLong");
  });
});
