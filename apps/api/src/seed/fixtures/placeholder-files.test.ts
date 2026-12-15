import { describe, expect, it } from "vitest";
import { crc32, placeholderDocx, placeholderPdf } from "./placeholder-files.js";

describe("placeholder PDF", () => {
  it("is a PDF whose cross-reference offsets point at its objects", () => {
    const pdf = placeholderPdf();
    const text = pdf.toString("latin1");
    expect(text.startsWith("%PDF-1.4\n")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    const startxref = Number(/startxref\n(\d+)\n%%EOF/.exec(text)?.[1]);
    expect(text.slice(startxref, startxref + 4)).toBe("xref");
    const offsets = [...text.slice(startxref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    expect(offsets).toHaveLength(6);
    offsets.forEach((offset, index) => expect(text.slice(offset, offset + 8), `object ${index + 1}`).toBe(`${index + 1} 0 obj\n`));
  });

  it("is the same on every run", () => {
    expect(placeholderPdf().equals(placeholderPdf())).toBe(true);
  });
});

describe("placeholder DOCX", () => {
  it("is a ZIP with the Word package parts and correct checksums", () => {
    const docx = placeholderDocx();
    expect(docx.subarray(0, 4).toString("latin1")).toBe("PK\u0003\u0004");
    const text = docx.toString("utf8");
    for (const part of ["[Content_Types].xml", "_rels/.rels", "word/document.xml"]) expect(text).toContain(part);
    // the first entry's stored CRC matches its data
    const nameLength = docx.readUInt16LE(26);
    const size = docx.readUInt32LE(18);
    const data = docx.subarray(30 + nameLength, 30 + nameLength + size);
    expect(docx.readUInt32LE(14)).toBe(crc32(data));
    expect(docx.equals(placeholderDocx())).toBe(true);
  });

  it("computes the standard CRC-32", () => {
    expect(crc32(Buffer.from("123456789"))).toBe(0xcbf43926);
  });
});
