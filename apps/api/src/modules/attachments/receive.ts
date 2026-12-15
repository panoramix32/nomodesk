// Reading the one file of an upload (multipart field `file`) with the size limit enforced while the bytes arrive: the
// parser stops handing over bytes at `UPLOAD_MAX_BYTES` + 1, what was collected is dropped at once, and the answer is
// 413 `upload.too-large`. At most the limit is ever held in memory; an oversized upload is never buffered whole.
import { ATTACHMENT_FIELD, PROBLEM_CODES } from "@nomodesk/shared";
import type { MultipartFile } from "@fastify/multipart";
import type { FastifyRequest } from "fastify";
import { problem } from "../../lib/problem.js";

export interface RawUpload {
  bytes: Buffer;
  /** The name as the browser sent it (raw UTF-8); sanitised by `safeFileName` before it is used. */
  fileName: string;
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

/** The `file` part of a multipart request: 415 when the request is not multipart, 400 without a `file` part. */
export async function receiveUpload(request: FastifyRequest, maxBytes: number): Promise<RawUpload> {
  if (!request.isMultipart()) throw problem(415, "request.unsupported-media-type");
  const part = await request.file({
    limits: { fileSize: maxBytes, files: 1, fields: 0, parts: 1 },
    throwFileSizeLimit: false,
  });
  if (!part) throw problem(400, PROBLEM_CODES.validation, { errors: [{ path: ATTACHMENT_FIELD, code: "required" }] });
  if (part.fieldname !== ATTACHMENT_FIELD) {
    part.file.resume();
    throw problem(400, PROBLEM_CODES.validation, { errors: [{ path: ATTACHMENT_FIELD, code: "required" }] });
  }
  const bytes = await collectLimited(part, maxBytes);
  return { bytes, fileName: part.filename };
}
