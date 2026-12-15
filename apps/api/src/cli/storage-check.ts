// `node dist/cli/storage-check.js` (SPEC §8 "Checked on the production stack", §11.4 item 12, ADR-30): proves the
// configured object store end to end. It writes one object of 1 MiB of random bytes, reads it back, compares the
// bytes, deletes it and checks that it is gone. deploy/smoke-local.sh runs it in the api container of the production
// stack (CI job `prod`), where the configuration resolves the S3 driver against Garage.
//
// The probe object lives under a reserved practice id (the nil uuid, never generated for a practice) and a fresh
// attachment id per run, so it has the attachment key shape the drivers insist on and cannot collide with a real
// attachment. What was written is removed also when the comparison fails. The output names steps, sizes and the
// driver only: never the key, the bucket, the endpoint or a credential; a failure carries the storage error kind and
// its plain provider code (`NoSuchBucket`, `ECONNREFUSED`), never a provider message.
//
// Exit codes: 0 every step passed · 1 a step failed (named in the output) or the configuration was refused.
import { randomBytes, randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import type { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { ConfigError, loadConfig } from "../config/env.js";
import {
  attachmentKey,
  createObjectStore,
  toStorageError,
  type ObjectStore,
} from "../modules/attachments/storage/index.js";

/** Size of the probe object: 1 MiB. */
export const PROBE_BYTES = 1024 * 1024;
/** The reserved practice, client and matter id of the probe key (no row ever carries the nil uuid). */
export const PROBE_RESERVED_ID = "00000000-0000-0000-0000-000000000000";

export interface Output {
  write(text: string): unknown;
}

type StoreCalls = Pick<ObjectStore, "put" | "get" | "delete"> & Partial<Pick<ObjectStore, "status">>;

/** A probe key: the attachment key shape under the reserved ids, with a fresh attachment id. */
export function probeKey(attachmentId: string = randomUUID()): string {
  return attachmentKey({
    practiceId: PROBE_RESERVED_ID,
    clientId: PROBE_RESERVED_ID,
    matterId: PROBE_RESERVED_ID,
    attachmentId,
  });
}

/** Reads a stream to its end, stopping once it holds more than `limit` bytes (a wrong object is not read whole). */
async function readAtMost(stream: Readable, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    chunks.push(buffer);
    size += buffer.length;
    if (size > limit) {
      stream.destroy();
      break;
    }
  }
  return Buffer.concat(chunks);
}

/** The safe description of a failed call: storage error kind and plain code, nothing else. */
function describe(error: unknown): string {
  const failure = toStorageError(error);
  return failure.causeCode ? `${failure.kind} (${failure.causeCode})` : failure.kind;
}

class StepFailed extends Error {
  constructor(
    readonly step: string,
    readonly reason: string,
  ) {
    super(`${step}: ${reason}`);
    this.name = "StepFailed";
  }
}

/**
 * Runs the round trip against `store` and returns the exit code (0 or 1). Every line goes to `output` (stdout by
 * default). The probe object is deleted whenever the write succeeded, whatever happened after it.
 */
export async function runStorageCheck(store: StoreCalls, output: Output = process.stdout): Promise<number> {
  const say = (line: string) => output.write(`${line}\n`);
  const key = probeKey();
  const body = randomBytes(PROBE_BYTES);
  let written = false;
  let failure: StepFailed | null = null;

  const step = async <T>(name: string, call: () => Promise<T>): Promise<T> => {
    try {
      return await call();
    } catch (error) {
      if (error instanceof StepFailed) throw error;
      throw new StepFailed(name, describe(error));
    }
  };

  try {
    if (store.status) {
      const status = await step("status", () => (store.status as () => Promise<string>)());
      if (status === "off") throw new StepFailed("status", "storage is off (STORAGE_DRIVER=off, or S3_ENDPOINT unset)");
      say(`storage-check: status ${status}`);
    }
    await step("write", () => store.put(key, body, "application/octet-stream"));
    written = true;
    say(`storage-check: ok write (${PROBE_BYTES} bytes)`);

    const read = await step("read", async () => readAtMost(await store.get(key), PROBE_BYTES));
    if (read.length !== body.length) {
      throw new StepFailed("compare", `read back ${read.length} bytes, wrote ${body.length}`);
    }
    if (!read.equals(body)) throw new StepFailed("compare", "the bytes read back differ from the bytes written");
    say("storage-check: ok read back, byte-identical");
  } catch (error) {
    failure = error instanceof StepFailed ? error : new StepFailed("unexpected", describe(error));
  }

  if (written) {
    try {
      await step("delete", () => store.delete(key));
      if (!failure) say("storage-check: ok delete");
    } catch (error) {
      failure ??= error as StepFailed;
      say(`storage-check: delete failed (${(error as StepFailed).reason}); one probe object may be left behind`);
    }
  }

  if (!failure) {
    try {
      const gone = await store.get(key).then(
        async (stream) => {
          stream.destroy();
          return false;
        },
        (error: unknown) => {
          const kind = toStorageError(error).kind;
          if (kind === "not-found") return true;
          throw new StepFailed("gone", `reading the deleted object failed with ${describe(error)}, not not-found`);
        },
      );
      if (!gone) throw new StepFailed("gone", "the deleted object can still be read");
      say("storage-check: ok gone");
    } catch (error) {
      failure = error instanceof StepFailed ? error : new StepFailed("gone", describe(error));
    }
  }

  if (failure) {
    say(`storage-check FAILED at step "${failure.step}": ${failure.reason}`);
    return 1;
  }
  say("storage-check passed: write, read back, compare, delete, gone");
  return 0;
}

/** True when the module at `moduleUrl` is the script node was started with (not an import, e.g. from a test). */
export function isEntryFile(moduleUrl: string, argv1: string | undefined = process.argv[1]): boolean {
  if (!argv1) return false;
  try {
    return realpathSync(fileURLToPath(moduleUrl)) === realpathSync(argv1);
  } catch {
    return false;
  }
}

async function main(): Promise<number> {
  const config = loadConfig(process.env);
  process.stdout.write(`storage-check: driver ${config.STORAGE_DRIVER}\n`);
  if (config.STORAGE_DRIVER === "off") {
    process.stdout.write(
      'storage-check FAILED at step "config": storage is off (set S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY)\n',
    );
    return 1;
  }
  return runStorageCheck(createObjectStore(config));
}

if (isEntryFile(import.meta.url)) {
  main().then(
    (code) => process.exit(code),
    (error: unknown) => {
      // Only the configuration error's own message (variable names) or the error's class: never values.
      const what = error instanceof ConfigError ? error.message : error instanceof Error ? error.name : "unknown error";
      process.stdout.write(`storage-check FAILED at step "setup": ${what}\n`);
      process.exit(1);
    },
  );
}
