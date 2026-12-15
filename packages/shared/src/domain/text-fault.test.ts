import { describe, expect, it } from "vitest";
import { freeTextCheck, textFault, type TextFaultCode } from "./text.js";

const ONE_LINE = { multiline: false };
const MULTI = { multiline: true };
const hex = (unit: number) => `U+${unit.toString(16).toUpperCase().padStart(4, "0")}`;

describe("textFault", () => {
  it("accepts plain Greek and Latin text, an empty text and astral characters (surrogate pairs)", () => {
    for (const options of [ONE_LINE, MULTI]) {
      expect(textFault("", options)).toBeNull();
      expect(textFault("Αποδοχή κληρονομιάς — Χ. Παπαδάκη", options)).toBeNull();
      expect(textFault("😀 at the start", options)).toBeNull();
      expect(textFault("at the end 😀", options)).toBeNull();
      expect(textFault("👩‍⚖️ ZWJ sequence", options)).toBeNull();
    }
  });

  it("refuses every C0 control and DEL in a one-line field, tab and line breaks included", () => {
    for (let unit = 0; unit < 0x20; unit += 1) {
      expect(textFault(`a${String.fromCharCode(unit)}b`, ONE_LINE), hex(unit)).toBe("control-character");
    }
    expect(textFault("a\u007fb", ONE_LINE)).toBe("control-character");
  });

  it("accepts only tab, LF and CR in a multi-line field and refuses the other C0 controls and DEL", () => {
    for (let unit = 0; unit < 0x20; unit += 1) {
      const allowed = unit === 0x09 || unit === 0x0a || unit === 0x0d;
      expect(textFault(`a${String.fromCharCode(unit)}b`, MULTI), hex(unit)).toBe(allowed ? null : "control-character");
    }
    expect(textFault("a\u007fb", MULTI)).toBe("control-character");
    expect(textFault("Πρώτη\r\nΔεύτερη\n\tΤρίτη\r", MULTI)).toBeNull();
  });

  it("accepts C1 controls and the characters around the ranges, which are not in the rule of SPEC 5.2", () => {
    for (const unit of [0x20, 0x7e, 0x80, 0x85, 0x9f, 0xa0, 0x2028, 0xfeff, 0xfffd]) {
      expect(textFault(`a${String.fromCharCode(unit)}b`, ONE_LINE), hex(unit)).toBeNull();
    }
  });

  it("refuses a lone high or low surrogate anywhere, and a pair written in the wrong order", () => {
    const cases = ["\ud800", "a\ud800", "\ud800a", "a\udfffb", "\udc00", "\udbff􏰀", "\ude00\ud83d", "😀\ud83d"];
    for (const text of cases) {
      expect(textFault(text, ONE_LINE), JSON.stringify(text)).toBe("encoding");
      expect(textFault(text, MULTI), JSON.stringify(text)).toBe("encoding");
    }
  });

  it("names a control character before an encoding fault, wherever each stands", () => {
    expect(textFault("\ud800a\u0000", ONE_LINE)).toBe("control-character");
    expect(textFault("\u0000a\ud800", ONE_LINE)).toBe("control-character");
    expect(textFault("\ud800\n", ONE_LINE)).toBe("control-character");
    expect(textFault("\ud800\n", MULTI)).toBe("encoding");
  });

  it("checks a 10 000-character note with Greek, tabs, CRLF and an emoji in one linear pass", () => {
    const chunk = "Συνάντηση με τον πελάτη\tγια την αγωγή.\r\n";
    const note = (chunk.repeat(Math.floor(9_990 / chunk.length)) + "😀").padEnd(10_000, "α");
    expect(note.length).toBe(10_000);
    expect(textFault(note, MULTI)).toBeNull();
    expect(textFault(note, ONE_LINE)).toBe("control-character");
    // A long text that would make a backtracking pattern struggle still answers at once.
    const started = performance.now();
    expect(textFault("😀".repeat(500_000) + "\ud800", MULTI)).toBe("encoding");
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});

describe("freeTextCheck", () => {
  const collect = (text: string, multiline: boolean) => {
    const issues: Array<{ code: string; message: string; params: { code: TextFaultCode } }> = [];
    freeTextCheck({ multiline })(text, { addIssue: (issue) => issues.push(issue) });
    return issues;
  };

  it("adds one custom issue whose message and params.code are the fault code, without the text", () => {
    expect(collect("secret\u0000text", false)).toEqual([
      { code: "custom", message: "control-character", params: { code: "control-character" } },
    ]);
    expect(collect("secret\ud800", true)).toEqual([{ code: "custom", message: "encoding", params: { code: "encoding" } }]);
  });

  it("adds nothing for an accepted text", () => {
    expect(collect("line one\nline two", true)).toEqual([]);
    expect(collect("one line", false)).toEqual([]);
  });
});
