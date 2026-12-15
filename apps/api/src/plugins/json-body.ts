// JSON request bodies, app-wide (ruling W3-INT-3, 15 Dec 2026). An empty body sent with `Content-Type: application/json`
// is read as no body: the routes without a body (`POST /users/:personId/resend-invite`, `POST /templates/:id/review`,
// the `DELETE` routes) are called that way by some HTTP clients, and Fastify's default parser would answer 400 before
// the handler. A route that requires a body still answers 400 `validation.failed`: its zod schema sees `undefined`.
// Anything non-empty goes to Fastify's own JSON parser, with prototype and constructor poisoning refused ("error"),
// so broken or poisoned JSON keeps the house 400; the body limit is the instance's (JSON_BODY_LIMIT, 413 above it).
//
// Registered once on the root instance before the modules, through fastify-plugin, so every route of every module
// inherits the parser.
import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";

export const JSON_TYPE = "application/json";

/** True when the raw body is empty or only whitespace. */
export function isEmptyBody(body: string): boolean {
  return body.trim() === "";
}

async function jsonBodyPlugin(app: FastifyInstance): Promise<void> {
  const parseJson = app.getDefaultJsonParser("error", "error");
  app.removeContentTypeParser(JSON_TYPE);
  app.addContentTypeParser(JSON_TYPE, { parseAs: "string" }, (request, body, done) => {
    const text = typeof body === "string" ? body : body.toString("utf8");
    if (isEmptyBody(text)) {
      done(null, undefined);
      return;
    }
    parseJson(request, text, done);
  });
}

export default fp(jsonBodyPlugin, { name: "nomodesk-json-body", fastify: "5.x" });
