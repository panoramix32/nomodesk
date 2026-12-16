// The application factory every module plugs into. buildApp() parses the configuration (throwing a ConfigError before
// anything listens), builds Fastify with the zod type provider and pino, registers the foundation plugins in their
// order, then autoloads src/modules/*/routes.ts. Hook order per request:
//   onRequest  Origin check (403) -> default-deny authentication (401/403)
//   preHandler global per-person rate limit (429) -> route preHandlers -> handler
// The instance is returned before ready(), so a test can still add routes; inject() and listen() make it ready.
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import Fastify, { type FastifyBaseLogger, type FastifyInstance } from "fastify";
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";
import type { DestinationStream } from "pino";
import { loadConfig, type Env } from "./config/env.js";
import { createDb, pingDb } from "./db/client.js";
import type { AuditRecorder } from "./lib/audit.js";
import { createClock, type Clock } from "./lib/clock.js";
import { handleFrameworkError, MAX_PARAM_LENGTH } from "./modules/ical/framework-errors.js";
import type { SessionResolver } from "./lib/types.js";
import auditPlugin from "./plugins/audit.js";
import authPlugin from "./plugins/auth.js";
import errorsPlugin from "./plugins/errors.js";
import healthPlugin from "./plugins/health.js";
import jobsPlugin, { type BossFactory } from "./plugins/jobs.js";
import jsonBodyPlugin from "./plugins/json-body.js";
import loggingPlugin, { ApiLogController, createLogger } from "./plugins/logging.js";
import { loadModules } from "./plugins/modules.js";
import rateLimitPlugin from "./plugins/rate-limit.js";
import securityPlugin from "./plugins/security.js";
import swaggerPlugin from "./plugins/swagger.js";

export type { AuthContext, SessionResolver } from "./lib/types.js";

/** JSON request bodies: 1 MB (SPEC §5.2, §12.3); upload routes set their own limit. */
export const JSON_BODY_LIMIT = 1024 * 1024;
export const MODULES_DIR = fileURLToPath(new URL("./modules", import.meta.url));

export interface AppOverrides {
  /** Typed configuration on top of the environment; a key present with `undefined` unsets the variable. */
  config?: Partial<Env>;
  /** The business clock; defaults to FIXED_NOW or the system time. */
  clock?: Clock;
  /** Wins over the resolver the auth module installs (tests: `asPerson(fixture)`). */
  sessionResolver?: SessionResolver;
  /** Wins over the recorder the audit module installs (tests: `RecordingAudit`). */
  audit?: AuditRecorder;
  /** Read by the mail module (T-6) as `app.injected.mailer` before it builds its own. */
  mailer?: unknown;
  /** Read by the storage module (T-16) as `app.injected.storage` before it builds its own. */
  storage?: unknown;
  /** Read by the auth module as `app.injected.authLimits`: smaller abuse budgets for tests (modules/auth/abuse.ts). */
  authLimits?: unknown;
  /** Where the logs go (tests capture them); stdout by default. */
  logStream?: DestinationStream;
  /** The modules directory to autoload, or false for none (foundation tests). */
  modulesDir?: string | false;
  /** pg-boss factory (tests of the job runner). */
  jobsFactory?: BossFactory;
}

export async function buildApp(overrides: AppOverrides = {}): Promise<FastifyInstance> {
  const config = loadConfig(process.env, overrides.config);
  const logger: FastifyBaseLogger = createLogger(config, overrides.logStream);

  const app = Fastify({
    loggerInstance: logger,
    // Only the proxy addresses in TRUST_PROXY are believed for X-Forwarded-For; never `true`.
    trustProxy: config.TRUST_PROXY.length > 0 ? config.TRUST_PROXY : false,
    bodyLimit: JSON_BODY_LIMIT,
    logController: new ApiLogController(),
    requestIdHeader: false,
    genReqId: () => randomUUID(),
    return503OnClosing: true,
    forceCloseConnections: true,
    // A calendar-feed token is a plain string (SPEC §4.10): a long or badly encoded one must reach the feed's unknown-token
    // 404 rather than Fastify's own 414 or 400. Both settings: T-30 scope extension, ruling 15 Dec 2026.
    routerOptions: { maxParamLength: MAX_PARAM_LENGTH },
    frameworkErrors: handleFrameworkError,
  });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.decorate("config", config);
  app.decorate("clock", overrides.clock ?? createClock(config.FIXED_NOW));
  app.decorate("injected", { mailer: overrides.mailer, storage: overrides.storage, authLimits: overrides.authLimits });

  const { db, pool } = createDb(config, (err) => app.log.error({ err }, "idle database client error"));
  app.decorate("db", db);
  app.addHook("onClose", async () => {
    await pool.end();
  });

  await app.register(errorsPlugin);
  // Before every other plugin and the modules: each encapsulated context copies the root's parsers when it is created.
  await app.register(jsonBodyPlugin);
  await app.register(loggingPlugin);
  await app.register(securityPlugin);
  await app.register(authPlugin, { sessionResolver: overrides.sessionResolver });
  await app.register(auditPlugin, { audit: overrides.audit });
  await app.register(rateLimitPlugin);
  await app.register(healthPlugin);
  await app.register(jobsPlugin, { factory: overrides.jobsFactory });
  await app.register(swaggerPlugin);

  app.health.register("db", () => pingDb(pool));

  const modulesDir = overrides.modulesDir ?? MODULES_DIR;
  if (modulesDir !== false) await loadModules(app, modulesDir);

  return app;
}
