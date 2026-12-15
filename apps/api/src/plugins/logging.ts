// Structured logs (SPEC §2.4): pino JSON to stdout. Fastify's own request logging is off; one line per response carries
// method, route pattern, status, duration, request id and person id, and never the raw URL (a calendar-feed token or a
// reset token is part of a URL), a body, a header or a query string. Redaction covers the credential paths anyway, for
// any object a module logs by mistake. Errors reach the log only in the allow-listed form of lib/safe-error.ts: a
// logMethod hook rewrites every error handed to any log call (under any key, or as the first argument) before pino
// derives a message from it, and replaces a log message that repeats a withheld error message; the `err`/`error`
// serialisers do the same for anything that reaches them another way, and redaction drops the database members as a
// last net.
import { LogController, type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import fp from "fastify-plugin";
import { pino, type DestinationStream, type Logger } from "pino";
import type { Env } from "../config/env.js";
import { isSafeError, safeError, safeErrorWithWithheld } from "../lib/safe-error.js";

export const REDACT_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  "res.headers['set-cookie']",
  "headers.authorization",
  "headers.cookie",
  "headers['set-cookie']",
  "*.headers.authorization",
  "*.headers.cookie",
  "authorization",
  "cookie",
  "password",
  "token",
  "newPassword",
  "currentPassword",
  "secret",
  "*.password",
  "*.token",
  "*.newPassword",
  "*.currentPassword",
  "*.secret",
  "*.*.password",
  "*.*.token",
  "*.*.newPassword",
  "*.*.currentPassword",
  "url",
  "*.url",
  "query",
  "*.query",
  // Database error members that hold values (the second net behind the error serialiser).
  ...["params", "detail", "where", "hint", "internalQuery"].flatMap((key) => [key, `*.${key}`, `*.*.${key}`]),
  "*.*.query",
];

/** Keys under which any value, even a thrown string, is treated as an error. */
const ERROR_KEYS: ReadonlySet<string> = new Set(["err", "error"]);
/** A withheld message shorter than this is not searched for in the log message (too many false hits). */
const MIN_WITHHELD = 4;
const WITHHELD_TEXT = "[error message withheld]";

function isErrorLike(value: unknown): boolean {
  if (value instanceof Error) return true;
  if (typeof value !== "object" || value === null) return false;
  const v = value as { message?: unknown; stack?: unknown };
  return typeof v.message === "string" && typeof v.stack === "string";
}

/**
 * The arguments of one log call with every error reduced to its allow-listed form: an error passed first becomes
 * `{ err }`; an error under any top-level key (and any value under `err`/`error`) is replaced; a message or format
 * argument that contains a withheld error message is replaced by a fixed text.
 */
export function sanitiseLogArgs(args: readonly unknown[]): unknown[] {
  const [first, ...rest] = args;
  const withheld: string[] = [];
  let merged: unknown = first;
  if (isErrorLike(first)) {
    const { safe, withheld: w } = safeErrorWithWithheld(first);
    merged = { err: safe };
    withheld.push(...w);
  } else if (typeof first === "object" && first !== null && !isSafeError(first)) {
    let copy: Record<string, unknown> | null = null;
    for (const [key, value] of Object.entries(first)) {
      const errorKey = ERROR_KEYS.has(key) && value !== undefined && value !== null;
      if ((errorKey || isErrorLike(value)) && !isSafeError(value)) {
        const { safe, withheld: w } = safeErrorWithWithheld(value);
        copy ??= { ...(first as Record<string, unknown>) };
        copy[key] = safe;
        withheld.push(...w);
      }
    }
    if (copy) merged = copy;
  }
  if (merged === first) return [...args];
  const leaks = (text: string) => withheld.some((w) => w.length >= MIN_WITHHELD && text.includes(w));
  return [merged, ...rest.map((arg) => (typeof arg === "string" && leaks(arg) ? WITHHELD_TEXT : arg))];
}

/**
 * One pino-shaped JSON line (level 60, fatal) for an error that ends the process, written where no logger exists yet
 * or where an asynchronous logger could lose the line before exit. The error is in its allow-listed form.
 */
export function fatalRecord(msg: string, err: unknown, base: Record<string, unknown> = {}): string {
  return `${JSON.stringify({ level: 60, time: new Date().toISOString(), ...base, err: safeError(err), msg })}\n`;
}

export interface ProcessHandlerOptions {
  /** Synchronous write of one line (server.ts: fs.writeSync to stderr). */
  write: (line: string) => void;
  exit: (code: number) => void;
  base?: Record<string, unknown>;
}

/**
 * An unhandled rejection or an uncaught exception is reported through the allow-list and ends the process with code 1
 * (Node's default handler would print the whole error, message, SQL and parameters included).
 */
export function installProcessHandlers(target: NodeJS.EventEmitter, options: ProcessHandlerOptions): void {
  const fatal = (msg: string) => (err: unknown) => {
    try {
      options.write(fatalRecord(msg, err, options.base));
    } finally {
      options.exit(1);
    }
  };
  target.on("unhandledRejection", fatal("unhandled promise rejection"));
  target.on("uncaughtException", fatal("uncaught exception"));
}

/** The `err`/`error` serialiser: anything that reaches it is reduced to the allow-listed form. */
function serializeError(value: unknown): unknown {
  return value === undefined ? value : safeError(value);
}

function serializeRequest(request: Partial<FastifyRequest>): Record<string, unknown> {
  return { method: request.method, route: request.routeOptions?.url ?? null };
}

function serializeReply(reply: Partial<FastifyReply>): Record<string, unknown> {
  return { status: reply.statusCode };
}

/**
 * Fastify's log lines without the raw URL: request logging is off (the onResponse line below replaces it), and the two
 * lines Fastify always writes with `request.raw.url` are rewritten to carry the route pattern instead.
 */
export class ApiLogController extends LogController {
  constructor() {
    super({ disableRequestLogging: true, requestIdLogLabel: "requestId" });
  }

  override routeNotFound(request: FastifyRequest): void {
    request.log.info({ method: request.method }, "route not found");
  }

  override headersAlreadySent(_error: Error, request: FastifyRequest, reply: FastifyReply): void {
    reply.log.warn({ route: request.routeOptions.url ?? null }, "reply was already sent; a handler is missing return reply");
  }

  // Fastify's own lines use the error message as the log message; these use a fixed text (the error is still logged,
  // through the allow-list).
  override defaultErrorLog(error: Error, request: FastifyRequest, reply: FastifyReply): void {
    const line = { route: request.routeOptions?.url ?? null, status: reply.statusCode, err: error };
    if (reply.statusCode >= 500) reply.log.error(line, "request failed");
    else reply.log.info(line, "request rejected");
  }

  override writeHeadError(error: Error, request: FastifyRequest, reply: FastifyReply): void {
    reply.log.warn({ route: request.routeOptions?.url ?? null, err: error }, "writing the response head failed");
  }
}

/** The API's pino logger; `stream` defaults to stdout (tests pass a capturing stream). */
export function createLogger(config: Pick<Env, "LOG_LEVEL" | "APP_VERSION">, stream?: DestinationStream): Logger {
  return pino(
    {
      level: config.LOG_LEVEL,
      base: { service: "api", version: config.APP_VERSION },
      redact: { paths: REDACT_PATHS, censor: "[redacted]" },
      // Fastify's default req serialiser logs the URL. Here a request or reply object logged anywhere is reduced to
      // the method, the route pattern and the status.
      serializers: { err: serializeError, error: serializeError, req: serializeRequest, res: serializeReply },
      hooks: {
        logMethod(args, method) {
          method.apply(this, sanitiseLogArgs(args) as Parameters<typeof method>);
        },
      },
      timestamp: pino.stdTimeFunctions.isoTime,
    },
    stream ?? process.stdout,
  );
}

async function loggingPlugin(app: FastifyInstance): Promise<void> {
  app.addHook("onResponse", async (request, reply) => {
    request.log.info(
      {
        method: request.method,
        route: request.routeOptions.url ?? null,
        status: reply.statusCode,
        durationMs: Math.round(reply.elapsedTime * 10) / 10,
        personId: request.auth?.personId ?? null,
      },
      "request completed",
    );
  });
}

export default fp(loggingPlugin, { name: "nomodesk-logging", fastify: "5.x" });
