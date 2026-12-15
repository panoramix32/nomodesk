// The wave 2 acceptance-test helpers behave as the tests rely on: the byte fixtures have the shape of the files they
// stand for, the multipart body is what a browser sends, the object store double stores and removes, and the problem
// readers read problem+json. These check the helpers only (not acceptance criteria) and run without a database.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  compoundFileBytes, crc32, docxBytes, emlBytes, fillerBytes, jpegBytes, MIB, MULTIPART_BOUNDARY, multipartUpload,
  pdfBytes, pngBytes, sha256Hex, xlsxBytes, zipArchiveBytes, zipBytes,
} from "./files.js";
import { MemoryStore } from "./store.js";
import { errorPaths, isRefusal, problemOf } from "./wave2.js";

describe("test helpers: byte fixtures", () => {
  it("computes the standard CRC-32 and the SHA-256 of a known text", () => {
    expect(crc32(Buffer.from("123456789", "ascii"))).toBe(0xcbf43926);
    expect(sha256Hex(Buffer.from("abc", "ascii"))).toBe(createHash("sha256").update("abc").digest("hex"));
  });

  it("makes the same filler on every call and a PDF of exactly the size asked", () => {
    expect(fillerBytes(100, "a").equals(fillerBytes(100, "a"))).toBe(true);
    expect(fillerBytes(100, "a").equals(fillerBytes(100, "b"))).toBe(false);
    const pdf = pdfBytes(MIB);
    expect(pdf.length).toBe(MIB);
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(pdf.subarray(-6).toString("latin1")).toContain("%%EOF");
    expect(() => pdfBytes(10)).toThrow();
  });

  it("writes a ZIP whose end record counts the entries and whose local headers carry the names", () => {
    const zip = zipBytes([
      { name: "a.txt", data: "alpha" },
      { name: "dir/b.txt", data: Buffer.from("beta") },
    ]);
    expect(zip.readUInt32LE(0)).toBe(0x04034b50);
    const end = zip.length - 22;
    expect(zip.readUInt32LE(end)).toBe(0x06054b50);
    expect(zip.readUInt16LE(end + 10)).toBe(2);
    expect(zip.includes(Buffer.from("dir/b.txt"))).toBe(true);
  });

  it("builds Office packages with their content-type part first and the other types with their signatures", () => {
    for (const [bytes, part] of [[docxBytes(), "word/document.xml"], [xlsxBytes(), "xl/workbook.xml"]] as const) {
      expect(bytes.subarray(30, 30 + "[Content_Types].xml".length).toString("utf8")).toBe("[Content_Types].xml");
      expect(bytes.includes(Buffer.from(part))).toBe(true);
    }
    expect(zipArchiveBytes().includes(Buffer.from("[Content_Types].xml"))).toBe(false);
    expect([...jpegBytes().subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
    expect([...pngBytes().subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect([...compoundFileBytes().subarray(0, 4)]).toEqual([0xd0, 0xcf, 0x11, 0xe0]);
    expect(emlBytes().includes(0)).toBe(false);
  });
});

describe("test helpers: multipart body", () => {
  it("writes the file name as raw UTF-8, the declared type and the bytes between the boundaries", () => {
    const bytes = Buffer.from([1, 2, 3, 4]);
    const { payload, headers } = multipartUpload({ name: "../Έκθεση.pdf", bytes, type: "application/pdf" });
    expect(headers["content-type"]).toBe(`multipart/form-data; boundary=${MULTIPART_BOUNDARY}`);
    const text = payload.toString("utf8");
    expect(text.startsWith(`--${MULTIPART_BOUNDARY}\r\n`)).toBe(true);
    expect(text).toContain('name="file"; filename="../Έκθεση.pdf"');
    expect(text).toContain("Content-Type: application/pdf");
    expect(text.endsWith(`\r\n--${MULTIPART_BOUNDARY}--\r\n`)).toBe(true);
    expect(payload.includes(bytes)).toBe(true);
  });
});

describe("test helpers: object store double", () => {
  it("stores, reads, deletes, reports its state and can be told to refuse writes", async () => {
    const store = new MemoryStore();
    await store.put("k/1", Buffer.from("abc"), "text/plain");
    expect(store.keys()).toEqual(["k/1"]);
    const chunks: Buffer[] = [];
    for await (const chunk of await store.get("k/1")) chunks.push(chunk as Buffer);
    expect(Buffer.concat(chunks).toString()).toBe("abc");
    await store.delete("k/1");
    expect(store.objects.size).toBe(0);
    await expect(store.get("k/1")).rejects.toThrow(/no such object/);
    store.putFailure = new Error("disk full (test)");
    await expect(store.put("k/2", Buffer.from("x"), "text/plain")).rejects.toThrow("disk full (test)");
    expect(store.objects.size).toBe(0);
    store.state = "error";
    expect(await store.status()).toBe("error");
  });
});

describe("test helpers: problem readers", () => {
  it("reads code and field paths from a problem body and tells a refusal from a missing route", () => {
    const refused = { statusCode: 400, body: JSON.stringify({ code: "validation.failed", errors: [{ path: "note", code: "too_small" }] }) };
    expect(problemOf(refused).code).toBe("validation.failed");
    expect(errorPaths(refused)).toEqual(["note"]);
    expect(isRefusal(refused)).toBe(true);
    expect(isRefusal({ statusCode: 404, body: JSON.stringify({ code: "not-found" }) })).toBe(false);
    expect(isRefusal({ statusCode: 400, body: "not json" })).toBe(false);
    expect(errorPaths({ body: "" })).toEqual([]);
  });
});
