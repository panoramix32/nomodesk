// The listening entry point (dist/server.js in the container, `pnpm dev` through tsx). A configuration refusal exits
// with code 1 before anything listens; SIGTERM and SIGINT close the server, the job scheduler and the pool, then exit.
import type { FastifyInstance } from "fastify";
import { buildApp } from "./app.js";
import { ConfigError } from "./config/env.js";

const SHUTDOWN_TIMEOUT_MS = 15_000;
const JOBS_RETRY_MS = 30_000;

async function startJobs(app: FastifyInstance): Promise<void> {
  try {
    await app.jobs.start();
  } catch (err) {
    app.log.error({ err }, "job scheduler failed to start; retrying");
    setTimeout(() => void startJobs(app), JOBS_RETRY_MS).unref();
  }
}

async function main(): Promise<void> {
  let app: FastifyInstance;
  try {
    app = await buildApp();
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(err.message);
      process.exitCode = 1;
      return;
    }
    throw err;
  }

  let closing = false;
  const shutdown = (signal: NodeJS.Signals) => {
    if (closing) return;
    closing = true;
    app.log.info({ signal }, "shutting down");
    const force = setTimeout(() => {
      app.log.error("shutdown timed out; exiting");
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    force.unref();
    app.close().then(
      () => {
        clearTimeout(force);
        process.exit(0);
      },
      (err: unknown) => {
        app.log.error({ err }, "shutdown failed");
        process.exit(1);
      },
    );
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);

  await app.listen({ host: app.config.HOST, port: app.config.PORT });
  await startJobs(app);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exitCode = 1;
});
