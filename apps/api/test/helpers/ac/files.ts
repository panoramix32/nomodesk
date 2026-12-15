// Byte fixtures for the upload tests of wave 2: small but real files of each type the allow-list names (PDF, DOCX,
// XLSX, JPEG, PNG, a compound file, a UTF-8 e-mail) and of the types it must refuse (ZIP archive, HTML, a Windows
// executable, SVG), a deterministic filler so a 1 MB file is not a run of one byte, and the multipart body a browser
// sends (the file name as raw UTF-8 bytes in the part header). No dependency beyond node:crypto.
import { createHash } from "node:crypto";

export const MIB = 1024 * 1024;

export function sha256Hex(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** `length` bytes that look random but are the same on every run (a hash chain from `seed`). */
export function fillerBytes(length: number, seed = "filler"): Buffer {
  const out = Buffer.alloc(length);
  let block = createHash("sha256").update(seed).digest();
  let offset = 0;
  while (offset < length) {
    block.copy(out, offset, 0, Math.min(block.length, length - offset));
    offset += block.length;
    block = createHash("sha256").update(block).digest();
  }
  return out;
}

const PDF_HEAD = Buffer.concat([Buffer.from("%PDF-1.7\n%", "latin1"), Buffer.from([0xe2, 0xe3, 0xcf, 0xd3]), Buffer.from("\n", "latin1")]);
const PDF_BODY =
  "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n" +
  "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n";
const PDF_TAIL = Buffer.from("\n%%EOF\n", "latin1");

/** A PDF of exactly `size` bytes: header, a tiny valid object tree, filler comment bytes, `%%EOF`. */
export function pdfBytes(size = 4096, seed = "pdf"): Buffer {
  const fixed = Buffer.concat([PDF_HEAD, Buffer.from(PDF_BODY, "latin1")]);
  const room = size - fixed.length - PDF_TAIL.length;
  if (room < 0) throw new Error(`a PDF fixture needs at least ${fixed.length + PDF_TAIL.length} bytes`);
  // The filler lives in a stream object so that it is not mistaken for syntax; its bytes are arbitrary.
  return Buffer.concat([fixed, fillerBytes(room, seed), PDF_TAIL]);
}

// --- ZIP (stored entries, no compression) ----------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Buffer): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = (CRC_TABLE[(c ^ byte) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A valid ZIP archive of stored (uncompressed) entries, in the order given. */
export function zipBytes(entries: ReadonlyArray<{ name: string; data: Buffer | string }>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const data = typeof entry.data === "string" ? Buffer.from(entry.data, "utf8") : entry.data;
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // flags: UTF-8 names
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt16LE(0, 10); // time
    local.writeUInt16LE(0x21, 12); // date 1980-01-01
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, name, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0x21, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += local.length + name.length + data.length;
  }
  const centralBytes = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBytes, end]);
}

const RELS =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="PART"/>' +
  "</Relationships>";

function contentTypes(partName: string, contentType: string): string {
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    `<Override PartName="${partName}" ContentType="${contentType}"/>` +
    "</Types>"
  );
}

/** A minimal but well-formed DOCX (Open XML package with a word/document.xml part). */
export function docxBytes(): Buffer {
  return zipBytes([
    {
      name: "[Content_Types].xml",
      data: contentTypes("/word/document.xml", "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"),
    },
    { name: "_rels/.rels", data: RELS.replace("PART", "word/document.xml") },
    {
      name: "word/document.xml",
      data:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Δοκιμή</w:t></w:r></w:p></w:body></w:document>',
    },
  ]);
}

/** A minimal but well-formed XLSX (Open XML package with an xl/workbook.xml part). */
export function xlsxBytes(): Buffer {
  return zipBytes([
    {
      name: "[Content_Types].xml",
      data: contentTypes("/xl/workbook.xml", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"),
    },
    { name: "_rels/.rels", data: RELS.replace("PART", "xl/workbook.xml") },
    {
      name: "xl/workbook.xml",
      data:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets><sheet name="Φύλλο1" sheetId="1"/></sheets></workbook>',
    },
  ]);
}

/** A plain ZIP archive (not an Office package): refused as an upload. */
export function zipArchiveBytes(): Buffer {
  return zipBytes([
    { name: "readme.txt", data: "Δοκιμή αρχείου ZIP" },
    { name: "data.bin", data: fillerBytes(256, "zip-archive") },
  ]);
}

export function jpegBytes(): Buffer {
  const head = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]);
  return Buffer.concat([head, fillerBytes(200, "jpeg"), Buffer.from([0xff, 0xd9])]);
}

/** A 1 × 1 PNG. */
export function pngBytes(): Buffer {
  return Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
    "base64",
  );
}

/** An OLE compound file (legacy DOC, XLS, PPT, MSG): the signature and a zeroed header. */
export function compoundFileBytes(): Buffer {
  return Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(1016)]);
}

/** A UTF-8 e-mail message with Greek text, no NUL bytes. */
export function emlBytes(): Buffer {
  return Buffer.from(
    [
      "From: Αποστολέας Δοκιμής <sender@example.test>",
      "To: Παραλήπτης Δοκιμής <recipient@example.test>",
      "Subject: Δοκιμαστικό μήνυμα",
      "Content-Type: text/plain; charset=utf-8",
      "",
      "Κείμενο του μηνύματος για δοκιμή.",
      "",
    ].join("\r\n"),
    "utf8",
  );
}

export function htmlBytes(): Buffer {
  return Buffer.from("<!DOCTYPE html><html><body><script>alert(1)</script></body></html>", "utf8");
}

export function svgBytes(): Buffer {
  return Buffer.from(
    '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>',
    "utf8",
  );
}

/** The start of a Windows executable: `MZ`, the DOS stub text, a PE header. */
export function exeBytes(): Buffer {
  const bytes = Buffer.alloc(256);
  bytes.write("MZ", 0, "latin1");
  bytes.writeUInt32LE(0x80, 0x3c);
  bytes.write("This program cannot be run in DOS mode.", 0x4e, "latin1");
  bytes.write("PE\0\0", 0x80, "latin1");
  return bytes;
}

// --- Multipart --------------------------------------------------------------------------------------------------------

export const MULTIPART_BOUNDARY = "----nomodeskTestBoundary0123456789";

export interface UploadFile {
  /** The file name as the browser sends it (any characters; written as raw UTF-8). */
  name: string;
  bytes: Buffer;
  /** The type the client declares; the server must decide from the bytes. */
  type?: string;
}

/** A `multipart/form-data` request body with one part, `file`, as a browser builds it. */
export function multipartUpload(file: UploadFile, field = "file"): { payload: Buffer; headers: Record<string, string> } {
  const name = file.name.replace(/"/g, "%22").replace(/\r|\n/g, "");
  const head = Buffer.from(
    `--${MULTIPART_BOUNDARY}\r\nContent-Disposition: form-data; name="${field}"; filename="${name}"\r\n` +
      `Content-Type: ${file.type ?? "application/octet-stream"}\r\n\r\n`,
    "utf8",
  );
  const tail = Buffer.from(`\r\n--${MULTIPART_BOUNDARY}--\r\n`, "utf8");
  return {
    payload: Buffer.concat([head, file.bytes, tail]),
    headers: { "content-type": `multipart/form-data; boundary=${MULTIPART_BOUNDARY}` },
  };
}
