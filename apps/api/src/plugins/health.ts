// Pluggable health checks (SPEC §2.4). `db` is registered by buildApp; the storage module (T-16) adds `storage`. Every
// check runs with a deadline; `ok` and `off` are healthy, an `error`, a throw or a timeout makes the report degraded.
import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import type { HealthCheck, HealthRegistry, HealthReport, HealthState } from "../lib/types.js";

export const HEALTH_CHECK_TIMEOUT_MS = 3_000;

async function runCheck(check: HealthCheck, timeoutMs: number): Promise<HealthState> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const deadline = new Promise<HealthState>((resolve) => {
      timer = setTimeout(() => resolve("error"), timeoutMs);
    });
    const result = await Promise.race([check(), deadline]);
    return result === "ok" || result === "off" ? result : "error";
  } catch {
    return "error";
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function createHealthRegistry(timeoutMs = HEALTH_CHECK_TIMEOUT_MS): HealthRegistry {
  const checks = new Map<string, HealthCheck>();
  return {
    register(name, check) {
      if (!/^[a-z][a-z0-9_]*$/.test(name) || name === "status" || name === "version") {
        throw new Error(`health check name "${name}" is not allowed`);
      }
      if (checks.has(name)) throw new Error(`health check "${name}" is already registered`);
      checks.set(name, check);
    },
    async run(): Promise<HealthReport> {
      const entries = await Promise.all(
        [...checks].map(async ([name, check]) => [name, await runCheck(check, timeoutMs)] as const),
      );
      const result: Record<string, HealthState> = Object.fromEntries(entries);
      const healthy = entries.every(([, state]) => state !== "error");
      return { status: healthy ? "ok" : "degraded", checks: result };
    },
    names: () => [...checks.keys()],
  };
}

async function healthPlugin(app: FastifyInstance): Promise<void> {
  app.decorate("health", createHealthRegistry());
}

export default fp(healthPlugin, { name: "nomodesk-health", fastify: "5.x" });
