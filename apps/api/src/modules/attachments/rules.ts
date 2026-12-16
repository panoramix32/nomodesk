// The pure rules of attachments (SPEC §8), framework-free: what an uploaded name becomes, which types are accepted
// (decided from the bytes with `file-type`, never from the extension or the declared type), and how a download is
// labelled (`Content-Disposition` with an RFC 5987 `filename*`, a content type from an allow-list).
import { createHash } from "node:crypto";
import { ATTACHMENT_LIMITS } from "@nomodesk/shared";
import { fileTypeFromBuffer } from "file-type";

// --- Names -------------------------------------------------------------------------------------------------------------

/** C0 and C1 controls, DEL, and the invisible format characters that can disguise an extension (bidi overrides, zero-width). */
const UNSAFE_CHARACTERS = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]/gu;
const SEPARATORS = /[\\/]+/g;
const FALLBACK_BASE = "αρχείο";
const MAX_EXTENSION = 16;

/** The extension of a name, lowercase, without the dot ("" when there is none). */
export function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  if (dot <= 0 || dot === name.length - 1) return "";
  return name.slice(dot + 1).toLowerCase();
}

/** Cuts a name to `max` code points, keeping a short extension. */
function truncate(name: string, max: number): string {
  const chars = Array.from(name);
  if (chars.length <= max) return name;
  const ext = extensionOf(name);
  if (ext !== "" && ext.length <= MAX_EXTENSION) {
    const tail = `.${ext}`;
    const base = Array.from(name.slice(0, name.length - tail.length));
    return `${base.slice(0, max - Array.from(tail).length).join("").trimEnd()}${tail}`;
  }
  return chars.slice(0, max).join("").trimEnd();
}

/**
 * The name stored for an upload: the last path segment only, without control and invisible format characters, without
 * path separators or runs of dots, trimmed, Unicode NFC, at most 255 characters. An empty result becomes `αρχείο.<ext>`
 * with the extension of the detected type. Never used in a storage key.
 */
export function safeFileName(raw: string | undefined, fallbackExtension: string): string {
  let name = (raw ?? "").normalize("NFC").replace(UNSAFE_CHARACTERS, "");
  const segments = name.split(SEPARATORS).filter((segment) => segment.trim() !== "");
  name = (segments.at(-1) ?? "")
    .replace(/\.{2,}/g, ".")
    .trim()
    .replace(/^[.\s]+/, "")
    .replace(/[.\s]+$/, "");
  if (name === "") name = fallbackExtension ? `${FALLBACK_BASE}.${fallbackExtension}` : FALLBACK_BASE;
  return truncate(name, ATTACHMENT_LIMITS.fileNameMax);
}

// --- Types -------------------------------------------------------------------------------------------------------------

export interface DetectedType {
  /** The type stored and served. */
  mime: string;
  /** The extension of the detected type, for a fallback name. */
  ext: string;
}

/** Types `file-type` recognises that SPEC §8 allows, stored under the type file-type names. */
const SNIFFED: Record<string, string> = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  "image/jpeg": "jpg",
  "image/png": "png",
};

/**
 * Legacy Office and Outlook files share the compound file format, so the bytes alone cannot tell them from any other
 * compound file (an installer, a thumbnail cache). SPEC §8 lists exactly DOC, XLS, PPT and MSG: a compound file is
 * accepted only under one of those four extensions, which also picks its stored type; every other one is refused.
 */
const COMPOUND_BY_EXTENSION: Record<string, string> = {
  doc: "application/msword",
  xls: "application/vnd.ms-excel",
  ppt: "application/vnd.ms-powerpoint",
  msg: "application/vnd.ms-outlook",
};

/** Plain text, only under these extensions, only valid UTF-8 without NUL bytes. */
const TEXT_BY_EXTENSION: Record<string, string> = {
  txt: "text/plain",
  eml: "message/rfc822",
};

function isUtf8Text(bytes: Buffer): boolean {
  if (bytes.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

/**
 * The type of an upload, or null when SPEC §8 does not allow it (answer 415). How each family is decided:
 * - PDF, JPEG, PNG: magic bytes (file-type); the name plays no part.
 * - DOCX, XLSX, PPTX: file-type reads the ZIP's `[Content_Types].xml` / part names; a plain ZIP, a JAR, an APK or any
 *   other ZIP-based format is reported as such and refused, whatever it is called. The name plays no part.
 * - DOC, XLS, PPT, MSG: compound-file magic bytes AND one of those four extensions; any other compound file is refused.
 * - Plain text (no magic bytes): only when nothing was recognised in the bytes, the name ends in .txt or .eml, and the
 *   bytes are valid UTF-8 without NUL. Every other text (.csv, .html, .svg, .xml, …) is refused.
 * - Anything else, including an empty file, is refused.
 */
export async function detectType(bytes: Buffer, fileName: string): Promise<DetectedType | null> {
  if (bytes.length === 0) return null;
  const ext = extensionOf(fileName);
  const sniffed = await fileTypeFromBuffer(bytes);
  if (sniffed) {
    const allowed = SNIFFED[sniffed.mime];
    if (allowed) return { mime: sniffed.mime, ext: allowed };
    if (sniffed.mime === "application/x-cfb") {
      const mime = COMPOUND_BY_EXTENSION[ext];
      return mime ? { mime, ext } : null;
    }
    return null;
  }
  const text = TEXT_BY_EXTENSION[ext];
  if (text && isUtf8Text(bytes)) return { mime: text, ext };
  return null;
}

// --- Name and type agree -----------------------------------------------------------------------------------------------

/** The extensions a stored type may carry in its name; the first is appended when the name has none of them. */
const EXTENSIONS_BY_TYPE: Record<string, readonly string[]> = {
  "application/pdf": ["pdf"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ["docx"],
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ["xlsx"],
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": ["pptx"],
  "image/jpeg": ["jpg", "jpeg"],
  "image/png": ["png"],
  ...Object.fromEntries(Object.entries(COMPOUND_BY_EXTENSION).map(([ext, mime]) => [mime, [ext]])),
  ...Object.fromEntries(Object.entries(TEXT_BY_EXTENSION).map(([ext, mime]) => [mime, [ext]])),
};

/**
 * The name with an extension of its stored type (release security review, SEC-2). The type is decided from the bytes,
 * so a name may claim something else: a PDF/HTML polyglot uploaded as `a.html` would download as `a.html` and open in
 * a browser. A name whose extension is one of the type's keeps it; any other gets the type's extension appended
 * (`a.html` -> `a.html.pdf`, `σημείωμα.pdf` holding a PNG -> `σημείωμα.pdf.png`), within the 255-character limit.
 * A type outside the allow-list (never stored) leaves the name as it is.
 */
export function nameForType(name: string, mime: string): string {
  const allowed = EXTENSIONS_BY_TYPE[mime];
  if (!allowed || allowed.includes(extensionOf(name))) return name;
  return truncate(`${name}.${allowed[0]}`, ATTACHMENT_LIMITS.fileNameMax);
}

// --- Downloads ---------------------------------------------------------------------------------------------------------

/** What a stored type is served as; anything not on this list leaves as `application/octet-stream`. */
const SERVED: Record<string, string> = {
  ...Object.fromEntries(Object.keys(SNIFFED).map((mime) => [mime, mime])),
  ...Object.fromEntries(Object.values(COMPOUND_BY_EXTENSION).map((mime) => [mime, mime])),
  "text/plain": "text/plain; charset=utf-8",
  "message/rfc822": "message/rfc822",
};

export function servedContentType(stored: string): string {
  return SERVED[stored] ?? "application/octet-stream";
}

/** RFC 5987 `value-chars`: attr-char stays, everything else is percent-encoded UTF-8. */
export function rfc5987(value: string): string {
  return encodeURIComponent(value).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** `attachment; filename="<ASCII fallback>"; filename*=UTF-8''<encoded>` (RFC 6266). */
export function contentDisposition(fileName: string): string {
  const name = fileName.replace(UNSAFE_CHARACTERS, "");
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\%;]/g, "_") || "file";
  return `attachment; filename="${ascii}"; filename*=UTF-8''${rfc5987(name)}`;
}

export function sha256Hex(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}
