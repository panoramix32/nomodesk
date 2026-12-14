// Scheduled jobs on pg-boss (SPEC §2.3; Postgres-backed, no Redis). Modules declare jobs with
// `app.jobs.register(name, cron, handler)`; only server.ts calls `start()`, so tests and scripts never start pg-boss
// and test the handlers directly. Crons are evaluated in Europe/Athens. pg-boss keeps its own `pgboss` schema.
import { BUSINESS_TIME_ZONE } from "@nomodesk/shared";
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import { PgBoss } from "pg-boss";
import type { Env } from "../config/env.js";
import type { JobDefinition, JobHandler, JobRegistry } from "../lib/types.js";

const NAME = /^[a-z][a-z0-9_.-]*$/;
/** Five cron fields (minute hour day month weekday). */
const CRON = /^\s*\S+(\s+\S+){4}\s*$/;

type BossLike = Pick<PgBoss, "start" | "stop" | "createQueue" | "schedule" | "work" | "on">;
export type BossFactory = () => BossLike;

/** pg-boss connection options from the configuration (never a URL built from the password). */
export function bossOptions(config: Env): ConstructorParameters<typeof PgBoss>[0] {
  if (config.DATABASE_URL) return { connectionString: config.DATABASE_URL, application_name: "nomodesk-jobs" };
  return {
    application_name: "nomodesk-jobs",
    ...(config.PGHOST ? { host: config.PGHOST } : {}),
    ...(config.PGPORT ? { port: config.PGPORT } : {}),
    ...(config.PGUSER ? { user: config.PGUSER } : {}),
    ...(config.PGPASSWORD ? { password: config.PGPASSWORD } : {}),
    ...(config.PGDATABASE ? { database: config.PGDATABASE } : {}),
  };
}

export function createJobRegistry(factory: BossFactory, log: FastifyBaseLogger): JobRegistry {
  const jobs = new Map<string, JobDefinition>();
  let boss: BossLike | null = null;

  return {
    register(name: string, cron: string, handler: JobHandler) {
      if (!NAME.test(name)) throw new Error(`job name "${name}" is not allowed`);
      if (!CRON.test(cron)) throw new Error(`job "${name}": "${cron}" is not a five-field cron expression`);
      if (jobs.has(name)) throw new Error(`job "${name}" is already registered`);
      if (boss) throw new Error(`job "${name}" registered after the scheduler started`);
      jobs.set(name, { name, cron, handler });
    },
    list: () => [...jobs.values()],
    get started() {
      return boss !== null;
    },
    async start() {
      if (boss) return;
      const instance = factory();
      instance.on("error", (err) => log.error({ err }, "job scheduler error"));
      await instance.start();
      boss = instance;
      for (const job of jobs.values()) {
        await instance.createQueue(job.name);
        await instance.schedule(job.name, job.cron, null, { tz: BUSINESS_TIME_ZONE });
        await instance.work(job.name, async () => {
          const started = Date.now();
          try {
            await job.handler();
            log.info({ job: job.name, durationMs: Date.now() - started }, "job completed");
          } catch (err) {
            log.error({ err, job: job.name }, "job failed");
            throw err;
          }
        });
      }
      log.info({ jobs: [...jobs.keys()] }, "job scheduler started");
    },
    async stop() {
      const instance = boss;
      boss = null;
      if (instance) await instance.stop({ graceful: true, timeout: 10_000 });
    },
  };
}

export interface JobsPluginOptions {
  factory?: BossFactory;
}

async function jobsPlugin(app: FastifyInstance, options: JobsPluginOptions): Promise<void> {
  const factory = options.factory ?? (() => new PgBoss(bossOptions(app.config)));
  const registry = createJobRegistry(factory, app.log);
  app.decorate("jobs", registry);
  app.addHook("onClose", async () => {
    await registry.stop();
  });
}

export default fp(jobsPlugin, { name: "nomodesk-jobs", fastify: "5.x" });
