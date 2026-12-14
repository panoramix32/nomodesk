import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { messages } from "@/i18n/messages";

const summary = createTranslator({ locale: "el", messages, namespace: "client.summary" });
const archived = createTranslator({ locale: "el", messages, namespace: "register" });

describe("Greek plural forms of the catalogue", () => {
  it("writes the client status sentence in singular and plural", () => {
    expect(summary("counts", { active: 1, archived: 1 })).toBe("1 ενεργός φάκελος, 1 αρχειοθετημένος.");
    expect(summary("counts", { active: 2, archived: 2 })).toBe("2 ενεργοί φάκελοι, 2 αρχειοθετημένοι.");
    expect(summary("counts", { active: 0, archived: 0 })).toBe("0 ενεργοί φάκελοι, 0 αρχειοθετημένοι.");
  });

  it("writes the archived count of a register block in singular and plural", () => {
    expect(archived("archived", { count: 1 })).toBe("+ 1 αρχειοθετημένος φάκελος");
    expect(archived("archived", { count: 2 })).toBe("+ 2 αρχειοθετημένοι φάκελοι");
  });

  it("writes the Σήμερα link of the register in singular and plural", () => {
    expect(archived("kicker.steps", { today: 1, late: 0 })).toBe("1 βήμα σήμερα, 0 εκπρόθεσμα");
    expect(archived("kicker.steps", { today: 6, late: 2 })).toBe("6 βήματα σήμερα, 2 εκπρόθεσμα");
  });
});
