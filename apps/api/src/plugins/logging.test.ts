// The API logger and errors: every way an error can be handed to a log call ends in the allow-listed form, and a log
// message that repeats a withheld database message is replaced. No database: the errors are built in the test.
import { DrizzleQueryError } from "drizzle-orm";
import type { FastifyReply, FastifyRequest } from "fastify";
import { EventEmitter } from "node:events";
import { Writable } from "node:stream";
import pg from "pg";
import { describe, expect, it } from "vitest";
import { AppError } from "../lib/problem.js";
import { ApiLogController, createLogger, fatalRecord, installProcessHandlers, sanitiseLogArgs } from "./logging.js";

const VALUE = "MARKER-ΑΛΦΑ client@example.test";

function capture() {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _enc, cb) {
      chunks.push(chunk.toString());
      cb();
    },
  });
  const text = () => chunks.join("");
  return {
    stream,
    text,
    records: () => text().split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>),
  };
}

function dbFailure(): DrizzleQueryError {
  const cause = new pg.DatabaseError(`invalid input syntax for type uuid: "${VALUE}"`, 1, "error");
  Object.assign(cause, { code: "22P02", detail: VALUE, severity: "ERROR", routine: "string_to_uuid" });
  return new DrizzleQueryError("select $1::uuid", [VALUE, "MARKER NOTE TEXT"], cause);
}

function logger() {
  const logs = capture();
  return { logs, log: createLogger({ LOG_LEVEL: "debug", APP_VERSION: "0.0.0-test" }, logs.stream) };
}

describe("API logger: errors", () => {
  it("reduces an error passed as the first argument and derives no message from it", () => {
    const { logs, log } = logger();
    log.error(dbFailure());
    expect(logs.text()).not.toMatch(/MARKER|Failed query|invalid input/);
    const [line] = logs.records();
    expect(line?.err).toMatchObject({ type: "DrizzleQueryError", cause: { type: "DatabaseError", code: "22P02" } });
    expect(line).not.toHaveProperty("msg");
  });

  it("reduces an error under err, error or any other key, also on a child logger", () => {
    const { logs, log } = logger();
    const child = log.child({ requestId: "req-1" });
    child.warn({ err: dbFailure() });
    child.error({ error: dbFailure() }, "lookup failed");
    child.error({ job: "audit.retention", failure: dbFailure() }, "job failed");
    log.info({ error: VALUE }, "a thrown string under error");
    expect(logs.text()).not.toMatch(/MARKER|Failed query|invalid input|NOTE TEXT/);
    const records = logs.records();
    expect(records).toHaveLength(4);
    expect(records[0]).toMatchObject({ requestId: "req-1", err: { type: "DrizzleQueryError" } });
    expect(records[1]).toMatchObject({ msg: "lookup failed", error: { type: "DrizzleQueryError" } });
    expect(records[2]).toMatchObject({ job: "audit.retention", failure: { type: "DrizzleQueryError" } });
    expect(records[3]).toMatchObject({ error: { type: "string" } });
  });

  it("reduces errors nested in objects and arrays and passed as format arguments", () => {
    const { logs, log } = logger();
    log.error({ ctx: { inner: { err: dbFailure() } } }, "nested");
    log.error({ failures: [dbFailure(), { cause: dbFailure() }] }, "in an array");
    log.error("positional %o and %j", dbFailure(), { wrapped: dbFailure() });
    log.error({ ctx: { error: VALUE } }, "a thrown string under a nested error key");
    expect(logs.text()).not.toMatch(/MARKER|Failed query|invalid input|NOTE TEXT/);
    const records = logs.records();
    expect(records[0]).toMatchObject({ ctx: { inner: { err: { type: "DrizzleQueryError" } } } });
    expect(records[1]).toMatchObject({ failures: [{ type: "DrizzleQueryError" }, { cause: { type: "DrizzleQueryError" } }] });
    expect(String(records[2]?.msg)).toContain("DrizzleQueryError");
    expect(records[3]).toMatchObject({ ctx: { error: { type: "string" } } });
  });

  it("replaces anything nested deeper than the limit and leaves ordinary lines untouched", () => {
    const { logs, log } = logger();
    log.warn({ a: { b: { c: { d: { e: { f: { err: dbFailure() } } } } } } }, "deep");
    expect(logs.text()).not.toContain("MARKER");
    expect(JSON.stringify(logs.records()[0])).toContain("[depth limit]");
    const plain = { route: "/x", list: [1, 2], nested: { ok: true } };
    const args = sanitiseLogArgs([plain, "msg"]);
    expect(args[0]).toBe(plain);
  });

  it("replaces a log message or format argument that repeats a withheld error message", () => {
    const { logs, log } = logger();
    const err = dbFailure();
    log.error({ err }, err.message);
    log.error({ err }, "failed: %s", err.message);
    expect(logs.text()).not.toContain("MARKER");
    const records = logs.records();
    expect(records[0]?.msg).toBe("[error message withheld]");
    expect(records[1]?.msg).toBe("failed: [error message withheld]");
  });

  it("leaves non-error members and safe messages alone", () => {
    const { logs, log } = logger();
    log.info({ reason: "missing-origin", status: 403 }, "origin check rejected the request");
    log.error({ err: new AppError(503, "storage.unavailable") });
    log.error({ err: new Error("a library message") });
    const records = logs.records();
    expect(records[0]).toMatchObject({ reason: "missing-origin", status: 403, msg: "origin check rejected the request" });
    expect(records[1]).toMatchObject({ msg: "storage.unavailable", err: { type: "AppError", message: "storage.unavailable" } });
    expect(records[2]?.err).toMatchObject({ type: "Error" });
    expect(logs.text()).not.toContain("a library message");
    expect(sanitiseLogArgs(["plain message"])).toEqual(["plain message"]);
  });

  it("redacts database members that reach the logger outside an error", () => {
    const { logs, log } = logger();
    log.warn({ params: [VALUE], detail: VALUE, ctx: { where: VALUE, hint: VALUE, inner: { params: [VALUE] } } }, "odd");
    expect(logs.text()).not.toContain("MARKER");
  });
});

describe("fatal process errors", () => {
  it("writes a fatal startup error as one JSON line with the reduced error only", () => {
    const line = fatalRecord("startup failed", dbFailure(), { service: "api", version: "1.2.3" });
    expect(line.endsWith("\n")).toBe(true);
    expect(line.trim().split("\n")).toHaveLength(1);
    expect(line).not.toMatch(/MARKER|Failed query|invalid input|NOTE TEXT/);
    expect(JSON.parse(line)).toMatchObject({
      level: 60,
      service: "api",
      version: "1.2.3",
      msg: "startup failed",
      err: { type: "DrizzleQueryError", cause: { type: "DatabaseError", code: "22P02" } },
    });
  });

  it("reports an unhandled rejection and an uncaught exception through the same path and exits with 1", () => {
    const target = new EventEmitter();
    const lines: string[] = [];
    const exits: number[] = [];
    installProcessHandlers(target, { write: (l) => lines.push(l), exit: (c) => exits.push(c), base: { service: "api" } });
    target.emit("unhandledRejection", dbFailure(), Promise.resolve());
    target.emit("uncaughtException", VALUE, "uncaughtException");
    expect(exits).toEqual([1, 1]);
    expect(lines.join("")).not.toMatch(/MARKER|Failed query|NOTE TEXT/);
    expect(lines.map((l) => JSON.parse(l) as Record<string, unknown>)).toMatchObject([
      { msg: "unhandled promise rejection", err: { type: "DrizzleQueryError" } },
      { msg: "uncaught exception", err: { type: "string" } },
    ]);
  });
});

describe("API log controller", () => {
  function fakeRequestReply(log: ReturnType<typeof createLogger>, statusCode: number) {
    const request = { method: "POST", routeOptions: { url: "/clients" } } as unknown as FastifyRequest;
    const reply = { statusCode, log } as unknown as FastifyReply;
    return { request, reply };
  }

  it("logs Fastify's default error line with a fixed message and the reduced error", () => {
    const { logs, log } = logger();
    const controller = new ApiLogController();
    const server = fakeRequestReply(log, 500);
    controller.defaultErrorLog(dbFailure(), server.request, server.reply);
    const client = fakeRequestReply(log, 400);
    controller.defaultErrorLog(dbFailure(), client.request, client.reply);
    controller.writeHeadError(dbFailure(), server.request, server.reply);
    expect(logs.text()).not.toMatch(/MARKER|Failed query/);
    const records = logs.records();
    expect(records.map((r) => r.msg)).toEqual(["request failed", "request rejected", "writing the response head failed"]);
    expect(records[0]).toMatchObject({ route: "/clients", status: 500, err: { type: "DrizzleQueryError" } });
  });
});
