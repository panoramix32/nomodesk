import { describe, expect, it } from "vitest";
import { fillPlaceholders, readSections } from "./content";

describe("legal text helpers", () => {
  it("fills known placeholders and leaves unknown ones as written", () => {
    const lookup = (name: string) => (name === "office" ? "[Γραφείο]" : undefined);
    expect(fillPlaceholders("Το {office}, {other}.", lookup)).toBe("Το [Γραφείο], {other}.");
  });

  it("reads sections with paragraphs and items and drops malformed entries", () => {
    const raw = [{ heading: "A", paragraphs: ["x", 3], items: ["y"] }, { paragraphs: ["no heading"] }, null, "text"];
    expect(readSections(raw)).toEqual([{ heading: "A", paragraphs: ["x"], items: ["y"] }]);
    expect(readSections(undefined)).toEqual([]);
  });
});
