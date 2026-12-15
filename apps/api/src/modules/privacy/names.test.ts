import { describe, expect, it } from "vitest";
import { collisionKey, exportDisposition, filePaths, matterFolders, MAX_SEGMENT_LENGTH, safeSegment, UniqueNames } from "./names.js";

describe("safeSegment: one archive path segment", () => {
  it("turns the slash of a matter code into a dash", () => {
    expect(safeSegment("Φ-2026/041", "matter")).toBe("Φ-2026-041");
  });

  it("cannot climb out of its folder or name an absolute path", () => {
    for (const raw of ["../../etc/passwd", "..", ".", "/etc/passwd", "C:\\Windows\\system.ini", "\\\\server\\share"]) {
      const out = safeSegment(raw, "file");
      expect(out).not.toMatch(/[/\\:]/);
      expect(out.startsWith(".")).toBe(false);
      expect(out).not.toBe("");
    }
    expect(safeSegment("..", "file")).toBe("file");
    expect(safeSegment("../../etc/passwd", "file")).toBe("-..-etc-passwd");
  });

  it("removes control, bidi and zero-width characters", () => {
    expect(safeSegment("invoice\u202Efdp.exe", "file")).toBe("invoicefdp.exe");
    expect(safeSegment("a\u0000b\u0007c\u200b.pdf", "file")).toBe("abc.pdf");
    expect(safeSegment("line\nbreak.txt", "file")).toBe("linebreak.txt");
  });

  it("removes the soft hyphen, the Mongolian vowel separator and the tag characters", () => {
    expect(safeSegment("Αί\u00adτηση\u180e.pdf", "file")).toBe("Αίτηση.pdf");
    expect(safeSegment("a\u{e0041}\u{e0001}b\u{e007f}.pdf", "file")).toBe("ab.pdf");
    expect(safeSegment("\u00ad\u180e\u{e0020}", "file")).toBe("file");
  });

  it("replaces the characters Windows refuses and trims trailing dots and spaces", () => {
    expect(safeSegment('a<b>c:d"e|f?g*h.pdf', "file")).toBe("a-b-c-d-e-f-g-h.pdf");
    expect(safeSegment("report.pdf. . ", "file")).toBe("report.pdf");
  });

  it("prefixes reserved device names", () => {
    expect(safeSegment("CON", "file")).toBe("_CON");
    expect(safeSegment("nul.txt", "file")).toBe("_nul.txt");
    expect(safeSegment("console.txt", "file")).toBe("console.txt");
    expect(safeSegment("CON .txt", "file")).toBe("_CON .txt");
    expect(safeSegment("com1 . .log", "file")).toBe("_com1 . .log");
    expect(safeSegment("Lpt9.tar.gz", "file")).toBe("_Lpt9.tar.gz");
    expect(safeSegment("CON-notes.txt", "file")).toBe("CON-notes.txt");
  });

  it("normalises to NFC", () => {
    const decomposed = "Αι\u0301τηση.pdf";
    expect(safeSegment(decomposed, "file")).toBe("Αίτηση.pdf");
  });

  it("cuts long names and keeps the extension", () => {
    const out = safeSegment(`${"α".repeat(300)}.docx`, "file");
    expect([...out].length).toBeLessThanOrEqual(MAX_SEGMENT_LENGTH);
    expect(out.endsWith(".docx")).toBe(true);
  });

  it("falls back when nothing is left", () => {
    expect(safeSegment("\u202E\u0000", "file")).toBe("file");
    expect(safeSegment("   ", "matter")).toBe("matter");
  });
});

describe("UniqueNames: duplicates within one folder", () => {
  it("numbers repeats before the extension, case-insensitively", () => {
    const names = new UniqueNames();
    expect(names.take("Αίτηση.pdf")).toBe("Αίτηση.pdf");
    expect(names.take("Αίτηση.pdf")).toBe("Αίτηση (2).pdf");
    expect(names.take("ΑΊΤΗΣΗ.PDF")).toBe("ΑΊΤΗΣΗ (3).PDF");
    expect(names.take("notes")).toBe("notes");
    expect(names.take("NOTES")).toBe("NOTES (2)");
  });

  it("treats names that differ only by accents or final sigma as duplicates", () => {
    const names = new UniqueNames();
    expect(names.take("Αίτησης.pdf")).toBe("Αίτησης.pdf");
    expect(names.take("Αιτησης.pdf")).toBe("Αιτησης (2).pdf");
    expect(names.take("ΑΙΤΗΣΗΣ.pdf")).toBe("ΑΙΤΗΣΗΣ (3).pdf");
    expect(names.take("Αίτησησ.pdf")).toBe("Αίτησησ (4).pdf");
    expect(collisionKey("Ένσταση ΚΑΣ")).toBe(collisionKey("ενσταση κασ"));
    expect(collisionKey("Αίτηση")).not.toBe(collisionKey("Αίτηση2"));
  });
});

describe("matterFolders and filePaths", () => {
  it("gives every matter its own folder and every file a unique path inside it", () => {
    const folders = matterFolders([
      { matterId: "m1", code: "Φ-2026/041" },
      { matterId: "m2", code: "Φ-2026-041" },
    ]);
    expect(folders.get("m1")).toBe("Φ-2026-041");
    expect(folders.get("m2")).toBe("Φ-2026-041 (2)");
    const paths = filePaths(
      [
        { attachmentId: "a1", matterId: "m1", fileName: "Αίτηση.pdf" },
        { attachmentId: "a2", matterId: "m1", fileName: "Αίτηση.pdf" },
        { attachmentId: "a3", matterId: "m1", fileName: "../x/Αίτηση.pdf" },
        { attachmentId: "a4", matterId: "m2", fileName: "Αίτηση.pdf" },
        { attachmentId: "a5", matterId: "gone", fileName: "lost.pdf" },
      ],
      folders,
    );
    expect(paths.get("a1")).toBe("files/Φ-2026-041/Αίτηση.pdf");
    expect(paths.get("a2")).toBe("files/Φ-2026-041/Αίτηση (2).pdf");
    expect(paths.get("a3")).toBe("files/Φ-2026-041/-x-Αίτηση.pdf");
    expect(paths.get("a4")).toBe("files/Φ-2026-041 (2)/Αίτηση.pdf");
    expect(paths.has("a5")).toBe(false);
    for (const path of paths.values()) expect(path.split("/")).toHaveLength(3);
  });
});

describe("exportDisposition", () => {
  it("is an ASCII attachment name built from the id only", () => {
    const value = exportDisposition("4f9c2b8e-1d2a-4c3b-9e8f-0a1b2c3d4e5f");
    expect(value).toBe('attachment; filename="client-export-4f9c2b8e-1d2a-4c3b-9e8f-0a1b2c3d4e5f.zip"');
    expect(exportDisposition('x"; filename=evil.exe')).toMatch(/^attachment; filename="client-export-[0-9a-f-]*\.zip"$/);
    expect(/^[\x20-\x7e]+$/.test(value)).toBe(true);
  });
});
