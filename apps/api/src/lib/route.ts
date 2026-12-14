// defineRoute: the only way a module registers an API route (SPEC §5, ADR-3). It takes the contract entry from
// packages/shared (`routes.<key>`), wires its zod schemas into Fastify's validation and serialisation, and carries the
// entry's auth level into the route config, where the default-deny hook (plugins/auth.ts) reads it. An entry without
// a valid auth level cannot be registered.
import { AUTH_LEVELS, type RouteDef } from "@nomodesk/shared";
import type { FastifyInstance, FastifyReply, FastifyRequest, FastifySchema } from "fastify";
import type { z } from "zod";

type Part<R, K extends "params" | "query" | "body"> = R extends { readonly [P in K]: infer S extends z.ZodType }
  ? z.output<S>
  : unknown;

/** The request of a contract route, with params, query and body typed from its zod schemas (already validated). */
export type RouteRequest<R extends RouteDef> = FastifyRequest<{
  Params: Part<R, "params">;
  Querystring: Part<R, "query">;
  Body: Part<R, "body">;
}>;

/** What a handler returns: the JSON body (`json`), nothing (`empty`, 204) or raw bytes/text; or the reply it sent. */
export type RouteResult<R extends RouteDef> = R["responseKind"] extends "json"
  ? z.output<R["response"]>
  : R["responseKind"] extends "empty"
    ? void
    : unknown;

export type RouteHandler<R extends RouteDef> = (
  request: RouteRequest<R>,
  reply: FastifyReply,
) => Promise<RouteResult<R> | FastifyReply>;

/** Fastify schema of a contract entry: params, query, JSON body and, for JSON answers, the success response. */
export function routeSchema(route: RouteDef): FastifySchema {
  const schema: FastifySchema = {};
  if (route.params) schema.params = route.params;
  if (route.query) schema.querystring = route.query;
  if (route.body && !route.multipart) schema.body = route.body;
  if (route.responseKind === "json") schema.response = { [route.status]: route.response };
  return schema;
}

export function defineRoute<const R extends RouteDef>(app: FastifyInstance, route: R, handler: RouteHandler<R>): void {
  if (!(AUTH_LEVELS as readonly string[]).includes(route.auth as string)) {
    throw new Error(
      `defineRoute ${route.method} ${route.path}: the contract entry has no valid auth level (public, user or admin)`,
    );
  }
  app.route({
    method: route.method,
    url: route.path,
    schema: routeSchema(route),
    config: { auth: route.auth },
    handler: async (request, reply) => {
      reply.code(route.status);
      if (route.contentType) reply.type(route.contentType);
      const result = await handler(request as RouteRequest<R>, reply);
      if (reply.sent || result === reply) return reply;
      if (route.responseKind === "empty") return reply.code(204).send();
      return result;
    },
  });
}
