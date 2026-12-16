import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { placeholderDocx, placeholderPdf, storedZip } from "../../seed/fixtures/placeholder-files.js";
import {
  contentDisposition,
  detectType,
  extensionOf,
  nameForType,
  rfc5987,
  safeFileName,
  servedContentType,
  sha256Hex,
} from "./rules.js";

describe("safeFileName", () => {
  it("keeps a Greek name as it is", () => {
    expect(safeFileName("Γνωμοδότηση 14-12.pdf", "pdf")).toBe("Γνωμοδότηση 14-12.pdf");
  });

  it("keeps only the last path segment and never a separator or a dot run", () => {
    for (const raw of ["../../etc/σημείωμα.pdf", "..\\..\\σημείωμα.pdf", "/abs/σημείωμα.pdf", "C:\\x\\σημείωμα.pdf"]) {
      const name = safeFileName(raw, "pdf");
      expect(name, raw).toBe("σημείωμα.pdf");
    }
    expect(safeFileName("a..b...pdf", "pdf")).toBe("a.b.pdf");
    expect(safeFileName("../..", "png")).toBe("αρχείο.png");
  });

  it("removes control characters and the invisible characters that disguise an extension", () => {
    expect(safeFileName("έκθεση\u202Efdp.exe", "pdf")).toBe("έκθεσηfdp.exe");
    expect(safeFileName("a\u0000b\r\nc\u007f.pdf", "pdf")).toBe("abc.pdf");
    expect(safeFileName("x\u200By\uFEFF.pdf", "pdf")).toBe("xy.pdf");
  });

  it("gives a name of control characters only a safe non-empty name with the detected extension", () => {
    expect(safeFileName("\u0001\u0002\u0003", "docx")).toBe("αρχείο.docx");
    expect(safeFileName("", "pdf")).toBe("αρχείο.pdf");
    expect(safeFileName(undefined, "")).toBe("αρχείο");
    expect(safeFileName(" . ", "png")).toBe("αρχείο.png");
  });

  it("shortens a long name to 255 characters and keeps its extension", () => {
    const name = safeFileName(`${"α".repeat(296)}.pdf`, "pdf");
    expect(Array.from(name)).toHaveLength(255);
    expect(name.endsWith(".pdf")).toBe(true);
    const noExtension = safeFileName("β".repeat(400), "pdf");
    expect(Array.from(noExtension)).toHaveLength(255);
  });

  it("never splits a surrogate pair when it shortens", () => {
    const name = safeFileName(`${"😀".repeat(300)}.txt`, "txt");
    expect(Array.from(name)).toHaveLength(255);
    expect(name).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });

  it("composes decomposed accents (NFC)", () => {
    expect(safeFileName("e\u0301.pdf", "pdf")).toBe("\u00e9.pdf");
  });
});

describe("extensionOf", () => {
  it("reads the last extension in lowercase and none for dotfiles or a trailing dot", () => {
    expect(extensionOf("a.TAR.GZ")).toBe("gz");
    expect(extensionOf(".env")).toBe("");
    expect(extensionOf("name.")).toBe("");
    expect(extensionOf("name")).toBe("");
  });
});

const cfb = () => Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(1016)]);
const png = () =>
  Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

describe("detectType", () => {
  it("decides from the bytes whatever the name says", async () => {
    expect(await detectType(png(), "σημείωμα.pdf")).toEqual({ mime: "image/png", ext: "png" });
    expect(await detectType(placeholderPdf(), "x.docx")).toEqual({ mime: "application/pdf", ext: "pdf" });
    expect((await detectType(placeholderDocx(), "x.pdf"))?.mime).toBe(
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    );
  });

  it("refuses an archive, markup, an executable and an empty file", async () => {
    const zip = storedZip([{ name: "readme.txt", data: "κείμενο" }]);
    const html = Buffer.from("<!DOCTYPE html><html><script>alert(1)</script></html>");
    const svg = Buffer.from('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"></svg>');
    const exe = Buffer.alloc(256);
    exe.write("MZ", 0, "latin1");
    exe.writeUInt32LE(0x80, 0x3c);
    exe.write("PE\0\0", 0x80, "latin1");
    for (const [what, bytes] of [["zip", zip], ["html", html], ["svg", svg], ["exe", exe], ["empty", Buffer.alloc(0)]] as const) {
      expect(await detectType(bytes, "document.pdf"), what).toBeNull();
    }
  });

  it("accepts a compound file only as DOC, XLS, PPT or MSG, typed by that extension", async () => {
    expect((await detectType(cfb(), "παλιό.doc"))?.mime).toBe("application/msword");
    expect((await detectType(cfb(), "πίνακας.XLS"))?.mime).toBe("application/vnd.ms-excel");
    expect((await detectType(cfb(), "παρουσίαση.ppt"))?.mime).toBe("application/vnd.ms-powerpoint");
    expect((await detectType(cfb(), "μήνυμα.msg"))?.mime).toBe("application/vnd.ms-outlook");
    for (const name of ["setup.msi", "document.pdf", "χωρίς-κατάληξη", "πρότυπο.dot", "Thumbs.db"]) {
      expect(await detectType(cfb(), name), name).toBeNull();
    }
  });

  it("refuses a ZIP-based file that is not DOCX, XLSX or PPTX whatever its name", async () => {
    const zip = storedZip([{ name: "readme.txt", data: "κείμενο" }]);
    const jar = storedZip([
      { name: "META-INF/MANIFEST.MF", data: "Manifest-Version: 1.0\r\nMain-Class: x.Main\r\n" },
      { name: "x/Main.class", data: "cafebabe" },
    ]);
    for (const name of ["σύμβαση.docx", "πίνακας.xlsx", "παρουσίαση.pptx"]) {
      expect(await detectType(zip, name), name).toBeNull();
      expect(await detectType(jar, name), name).toBeNull();
    }
  });

  it("accepts plain text only as .txt or .eml, valid UTF-8, without NUL", async () => {
    const text = Buffer.from("Απλό κείμενο.\n", "utf8");
    expect(await detectType(text, "σημείωση.txt")).toEqual({ mime: "text/plain", ext: "txt" });
    expect(await detectType(text, "μήνυμα.eml")).toEqual({ mime: "message/rfc822", ext: "eml" });
    expect(await detectType(text, "σημείωση.csv")).toBeNull();
    expect(await detectType(text, "σημείωση.html")).toBeNull();
    expect(await detectType(Buffer.concat([text, Buffer.from([0])]), "σημείωση.txt")).toBeNull();
    expect(await detectType(Buffer.concat([text, Buffer.from([0xff, 0xfe])]), "σημείωση.txt")).toBeNull();
  });
});

describe("name and detected type", () => {
  it("appends the detected type's extension to a name that claims another type", async () => {
    const polyglot = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.from("<html><script>alert(1)</script></html>")]);
    const type = await detectType(polyglot, "a.html");
    expect(type).toEqual({ mime: "application/pdf", ext: "pdf" });
    expect(nameForType(safeFileName("a.html", type!.ext), type!.mime)).toBe("a.html.pdf");
    expect(nameForType("σημείωμα.pdf", "image/png")).toBe("σημείωμα.pdf.png");
    expect(nameForType("έκθεση", "application/pdf")).toBe("έκθεση.pdf");
    expect(nameForType("run.exe", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")).toBe("run.exe.docx");
  });

  it("keeps a name whose extension belongs to its type, in any case", () => {
    expect(nameForType("Γνωμοδότηση 14-12.pdf", "application/pdf")).toBe("Γνωμοδότηση 14-12.pdf");
    expect(nameForType("ΦΩΤΟ.JPEG", "image/jpeg")).toBe("ΦΩΤΟ.JPEG");
    expect(nameForType("photo.jpg", "image/jpeg")).toBe("photo.jpg");
    expect(nameForType("παλιό.doc", "application/msword")).toBe("παλιό.doc");
    expect(nameForType("μήνυμα.eml", "message/rfc822")).toBe("μήνυμα.eml");
    expect(nameForType("σημείωση.txt", "text/plain")).toBe("σημείωση.txt");
  });

  it("stays within 255 characters and keeps the appended extension", () => {
    const name = nameForType(`${"α".repeat(251)}.html`, "application/pdf");
    expect(Array.from(name).length).toBeLessThanOrEqual(255);
    expect(extensionOf(name)).toBe("pdf");
  });

  it("leaves the name of a type outside the allow-list alone", () => {
    expect(nameForType("x.html", "text/html")).toBe("x.html");
  });
});

describe("download labels", () => {
  it("encodes a Greek name in filename* and keeps an ASCII fallback without quotes or backslashes", () => {
    const header = contentDisposition('Έκθεση "επίδοσης"\\;%.pdf');
    expect(header.startsWith("attachment; ")).toBe(true);
    const fallback = /filename="([^"]*)"/.exec(header)?.[1] ?? "";
    expect(fallback).toMatch(/^[\x20-\x7e]+$/);
    expect(fallback).not.toMatch(/["\\;%]/);
    const encoded = /filename\*=UTF-8''(\S+)$/.exec(header)?.[1] ?? "";
    expect(decodeURIComponent(encoded)).toBe('Έκθεση "επίδοσης"\\;%.pdf');
    expect(encoded).not.toMatch(/[\s"';()*]/);
  });

  it("drops a control character that would split the header", () => {
    const header = contentDisposition("a\r\nSet-Cookie: x.pdf");
    expect(header).not.toMatch(/[\r\n]/);
  });

  it("percent-encodes the characters RFC 5987 leaves out of attr-char", () => {
    expect(rfc5987("a'b(c)d*e")).toBe("a%27b%28c%29d%2Ae");
  });

  it("serves only allow-listed types and anything else as octet-stream", () => {
    expect(servedContentType("application/pdf")).toBe("application/pdf");
    expect(servedContentType("text/plain")).toBe("text/plain; charset=utf-8");
    expect(servedContentType("text/html")).toBe("application/octet-stream");
    expect(servedContentType("image/svg+xml")).toBe("application/octet-stream");
  });

  it("hashes with SHA-256 in lowercase hex", () => {
    const digest = sha256Hex(Buffer.from("abc"));
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(digest).toBe(createHash("sha256").update("abc").digest("hex"));
    expect(digest.startsWith("ba7816bf")).toBe(true);
  });
});
