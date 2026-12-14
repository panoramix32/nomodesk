// createTestApp: buildApp with test defaults. The business clock is pinned to FIXED_NOW (2026-12-14T09:00:00+02:00
// from the vitest configs), the audit recorder is a RecordingAudit unless one is passed, logs are silent unless a
// stream is passed (captureLogs), and the app is returned before ready() so a test can add its own routes.
import { Writable } from "node:stream";
import type { FastifyInstance } from "fastify";
import { buildApp, type AppOverrides } from "../../src/app.js";
import type { AuditRecorder } from "../../src/lib/audit.js";
import { RecordingAudit } from "./audit.js";

export const TEST_FIXED_NOW = "2026-12-14T09:00:00+02:00";

export interface TestApp extends FastifyInstance {
  /** The recorder in force when the test passed none. */
  recordedAudit: RecordingAudit | null;
}

export async function createTestApp(overrides: AppOverrides = {}): Promise<TestApp> {
  const audit: AuditRecorder = overrides.audit ?? new RecordingAudit();
  const app = (await buildApp({
    ...overrides,
    audit,
    config: {
      LOG_LEVEL: overrides.logStream ? "info" : "silent",
      ...overrides.config,
    },
  })) as TestApp;
  app.recordedAudit = audit instanceof RecordingAudit ? audit : null;
  return app;
}

export interface CapturedLogs {
  stream: Writable;
  /** Every line written so far. */
  lines(): string[];
  /** Parsed JSON lines. */
  records(): Array<Record<string, unknown>>;
  text(): string;
}

/** A log sink for `createTestApp({ logStream })`; pino writes one JSON line per record. */
export function captureLogs(): CapturedLogs {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer | string, _encoding, callback) {
      chunks.push(chunk.toString());
      callback();
    },
  });
  const text = () => chunks.join("");
  const lines = () => text().split("\n").filter((l) => l.trim() !== "");
  return {
    stream,
    text,
    lines,
    records: () => lines().map((l) => JSON.parse(l) as Record<string, unknown>),
  };
}
