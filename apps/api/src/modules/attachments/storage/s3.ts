// The `s3` driver: Garage in production (SPEC §8, ADR-8), any S3-compatible API with path-style addressing. Endpoint,
// region, bucket and credentials come from the configuration only; nothing of them, and no provider message, ever
// reaches an error or a log line: every failure becomes a `StorageError` (`not-found` or `unavailable`). Objects are
// streamed back to the API, never exposed through a signed URL.
import { Readable } from "node:stream";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import type { Env } from "../../../config/env.js";
import { isAttachmentKey } from "./keys.js";
import { StorageError, toStorageError, type ObjectStore, type StorageStatus } from "./types.js";

/** The only call the driver makes on the client (a stub in unit tests). */
export interface S3Sender {
  send(command: PutObjectCommand | GetObjectCommand | DeleteObjectCommand | HeadBucketCommand): Promise<unknown>;
}

/** Garage's region name (docker/garage.toml `s3_region`) when S3_REGION is not set. */
export const DEFAULT_S3_REGION = "garage";

type S3Env = Pick<Env, "S3_ENDPOINT" | "S3_REGION" | "S3_BUCKET" | "S3_ACCESS_KEY_ID" | "S3_SECRET_ACCESS_KEY" | "S3_FORCE_PATH_STYLE">;

/** The client for the configured endpoint. The config has already refused STORAGE_DRIVER=s3 without these variables. */
export function createS3Client(env: S3Env): S3Client {
  if (!env.S3_ENDPOINT || !env.S3_ACCESS_KEY_ID || !env.S3_SECRET_ACCESS_KEY) {
    throw new Error("STORAGE_DRIVER=s3 needs S3_ENDPOINT, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY");
  }
  return new S3Client({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION ?? DEFAULT_S3_REGION,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY },
    // S3-compatible servers differ in their support of the SDK's default flexible checksums; send them only when an
    // operation requires one. Integrity is the SHA-256 the API records itself.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    maxAttempts: 2,
    requestHandler: { connectionTimeout: 3_000, requestTimeout: 30_000 },
  });
}

function bodyStream(body: unknown): Readable {
  if (body instanceof Readable) return body;
  if (body && typeof body === "object" && "transformToWebStream" in body) {
    return Readable.fromWeb((body as { transformToWebStream(): WebReadableStream<Uint8Array> }).transformToWebStream());
  }
  if (body instanceof Uint8Array) return Readable.from([Buffer.from(body)]);
  throw new StorageError("unavailable");
}

export class S3ObjectStore implements ObjectStore {
  constructor(
    private readonly client: S3Sender,
    private readonly bucket: string,
  ) {
    if (bucket.trim() === "") throw new Error("the s3 storage driver needs a bucket");
  }

  private checked(key: string): string {
    if (!isAttachmentKey(key)) throw new StorageError("invalid-key");
    return key;
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    const Key = this.checked(key);
    try {
      await this.client.send(
        new PutObjectCommand({ Bucket: this.bucket, Key, Body: body, ContentType: contentType, ContentLength: body.length }),
      );
    } catch (error) {
      throw toStorageError(error);
    }
  }

  async get(key: string): Promise<Readable> {
    const Key = this.checked(key);
    let response: { Body?: unknown };
    try {
      response = (await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key }))) as { Body?: unknown };
    } catch (error) {
      throw toStorageError(error);
    }
    if (response.Body === undefined || response.Body === null) throw new StorageError("not-found");
    return bodyStream(response.Body);
  }

  async delete(key: string): Promise<void> {
    const Key = this.checked(key);
    try {
      await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key }));
    } catch (error) {
      const mapped = toStorageError(error);
      if (mapped.kind === "not-found") return;
      throw mapped;
    }
  }

  async status(): Promise<StorageStatus> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
      return "ok";
    } catch {
      return "error";
    }
  }
}
