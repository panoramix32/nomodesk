// An empty request body sent with `Content-Type: application/json` is read as no body, inside the calling module's
// encapsulated context only. The admin routes without a body (`POST /users/:personId/resend-invite`,
// `POST /templates/:templateId/review`, `DELETE /templates/:templateId`) are called that way by some HTTP clients, and
// Fastify's default parser would answer 400 before the handler. Anything else goes to Fastify's default JSON parser
// with the same protection (prototype and constructor poisoning refused) and the same body limit.
import type { FastifyInstance } from "fastify";

export const JSON_TYPE = "application/json";

/** True when the raw body is empty or only whitespace. */
export function isEmptyBody(body: string): boolean {
  return body.trim() === "";
}

export function acceptEmptyJsonBody(app: FastifyInstance): void {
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
