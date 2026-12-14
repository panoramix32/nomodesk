// Structured logs (SPEC §2.4): pino JSON to stdout. Fastify's own request logging is off; one line per response carries
// method, route pattern, status, duration, request id and person id, and never the raw URL (a calendar-feed token or a
// reset token is part of a URL), a body, a header or a query string. Redaction covers the credential paths anyway, for
// any object a module logs by mistake.
import { LogController, type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import fp from "fastify-plugin";
import { pino, type DestinationStream, type Logger } from "pino";
import type { Env } from "../config/env.js";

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
];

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
      serializers: { err: pino.stdSerializers.err, req: serializeRequest, res: serializeReply },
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
