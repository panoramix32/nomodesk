// Reading the one file of an upload (multipart field `file`) with the size limit enforced while the bytes arrive: the
// parser stops handing over bytes at `UPLOAD_MAX_BYTES` + 1, what was collected is dropped at once, and the answer is
// 413 `upload.too-large`. At most the limit is ever held in memory; an oversized upload is never buffered whole.
// The body must be exactly one file part named `file`: no part, a field, a second file or a file under another name
// answers 400 `validation.failed` (path `file`), never a silent drop and never 413.
import { ATTACHMENT_FIELD, PROBLEM_CODES } from "@nomodesk/shared";
import type { MultipartFile } from "@fastify/multipart";
import type { FastifyRequest } from "fastify";
import { problem, type AppError } from "../../lib/problem.js";
import { UploadInterrupted, type InterruptReason } from "./upload-gate.js";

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

export interface ReceiveGuards {
  /** Aborts when the client goes away before the body is complete. */
  signal: AbortSignal;
  /** The longest gap between two arriving chunks. */
  idleMs: number;
  /** The longest the whole body may take. */
  totalMs: number;
}

/** True when the request's connection is gone before its body was received (busboy would wait on it for ever). */
export function isGone(raw: FastifyRequest["raw"]): boolean {
  if (raw.complete === true) return false;
  return raw.destroyed === true || raw.socket?.destroyed === true;
}

/**
 * `receiveUpload` that always settles. @fastify/multipart pipes the request into busboy and listens for the request's
 * 'close' only from the moment it is called: on a request whose connection already closed (an upload that waited in
 * the gate's queue while its client went away) neither 'end' nor 'close' comes again, and the read never settles. So:
 * a gone request is refused before the parser is attached, and the read races the abort signal, an idle deadline
 * (reset by every chunk) and a total deadline. A deadline or an abort rejects with `UploadInterrupted`; the caller drops
 * the connection. The abandoned read is left to fail on its own (its rejection is swallowed).
 */
export async function receiveUploadGuarded(request: FastifyRequest, maxBytes: number, guards: ReceiveGuards): Promise<RawUpload> {
  if (guards.signal.aborted || isGone(request.raw)) throw new UploadInterrupted("client-aborted");
  const raw = request.raw;
  let idle: NodeJS.Timeout | undefined;
  let total: NodeJS.Timeout | undefined;
  let onData: (() => void) | undefined;
  let onAbort: (() => void) | undefined;
  const interrupted = new Promise<never>((_resolve, reject) => {
    const stop = (reason: InterruptReason) => reject(new UploadInterrupted(reason));
    const arm = () => {
      clearTimeout(idle);
      idle = setTimeout(() => stop("body-idle-timeout"), guards.idleMs);
    };
    onData = arm;
    onAbort = () => stop("client-aborted");
    arm();
    total = setTimeout(() => stop("body-total-timeout"), guards.totalMs);
    raw.on("data", onData);
    guards.signal.addEventListener("abort", onAbort, { once: true });
  });
  const reading = receiveUpload(request, maxBytes);
  reading.catch(() => {});
  try {
    return await Promise.race([reading, interrupted]);
  } finally {
    clearTimeout(idle);
    clearTimeout(total);
    if (onData) raw.off("data", onData);
    if (onAbort) guards.signal.removeEventListener("abort", onAbort);
  }
}
