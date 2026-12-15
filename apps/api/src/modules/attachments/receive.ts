// Reading the one file of an upload (multipart field `file`) with the size limit enforced while the bytes arrive: the
// parser stops handing over bytes at `UPLOAD_MAX_BYTES` + 1, what was collected is dropped at once, and the answer is
// 413 `upload.too-large`. At most the limit is ever held in memory; an oversized upload is never buffered whole.
// The body must be exactly one file part named `file`: no part, a field, a second file or a file under another name
// answers 400 `validation.failed` (path `file`), never a silent drop and never 413.
import { ATTACHMENT_FIELD, PROBLEM_CODES } from "@nomodesk/shared";
import type { MultipartFile } from "@fastify/multipart";
import type { FastifyRequest } from "fastify";
import { problem, type AppError } from "../../lib/problem.js";

export interface RawUpload {
  bytes: Buffer;
  /** The name as the browser sent it (raw UTF-8); sanitised by `safeFileName` before it is used. */
  fileName: string;
}

/** The parser's own limit errors for extra parts, fields or files: the request has the wrong shape (400). */
const SHAPE_LIMIT_CODES = new Set(["FST_PARTS_LIMIT", "FST_FILES_LIMIT", "FST_FIELDS_LIMIT"]);

function wrongShape(): AppError {
  return problem(400, PROBLEM_CODES.validation, { errors: [{ path: ATTACHMENT_FIELD, code: "single-file" }] });
}

/** Collects a file stream up to `maxBytes`; throws 413 as soon as the parser reports the limit. */
export async function collectLimited(part: Pick<MultipartFile, "file">, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  let tooLarge = false;
  for await (const chunk of part.file as AsyncIterable<Buffer>) {
    if (tooLarge) continue;
    total += chunk.length;
    if (part.file.truncated || total > maxBytes) {
      tooLarge = true;
      chunks.length = 0;
      continue;
    }
    chunks.push(chunk);
  }
  if (tooLarge || part.file.truncated) throw problem(413, PROBLEM_CODES.uploadTooLarge);
  return Buffer.concat(chunks, total);
}

/** The single `file` part of a multipart request: 415 when it is not multipart, 400 for any other shape. */
export async function receiveUpload(request: FastifyRequest, maxBytes: number): Promise<RawUpload> {
  if (!request.isMultipart()) throw problem(415, "request.unsupported-media-type");
  // throwFileSizeLimit is off for the module's multipart plugin: the limit is read from `truncated` below.
  const parts = request.parts({ limits: { fileSize: maxBytes, files: 1, fields: 0, parts: 1 } });
  let received: RawUpload | null = null;
  try {
    for await (const part of parts) {
      if (received !== null || part.type !== "file" || part.fieldname !== ATTACHMENT_FIELD) throw wrongShape();
      received = { bytes: await collectLimited(part, maxBytes), fileName: part.filename };
    }
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    if (typeof code === "string" && SHAPE_LIMIT_CODES.has(code)) throw wrongShape();
    throw error;
  }
  if (received === null) {
    throw problem(400, PROBLEM_CODES.validation, { errors: [{ path: ATTACHMENT_FIELD, code: "required" }] });
  }
  return received;
}
