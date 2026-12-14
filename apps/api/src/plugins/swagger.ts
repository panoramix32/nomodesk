// OpenAPI from the same zod schemas as validation (SPEC §5, ADR-3: documentation only, the api-client is derived from
// the route table). The document is built on demand with `app.swagger()`; no route serves it, so the public surface
// stays exactly the contract.
import swagger from "@fastify/swagger";
import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import { jsonSchemaTransform } from "fastify-type-provider-zod";

async function swaggerPlugin(app: FastifyInstance): Promise<void> {
  await app.register(swagger, {
    openapi: {
      openapi: "3.1.0",
      info: { title: "Nomodesk API", version: app.config.APP_VERSION },
    },
    transform: jsonSchemaTransform,
  });
}

export default fp(swaggerPlugin, { name: "nomodesk-swagger", fastify: "5.x" });
