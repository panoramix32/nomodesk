// The audit recorder slot (SPEC §7). `app.audit` is the recorder in force: an injected one (tests), the one the audit
// module installs (T-7, Postgres), or the fail-closed default that refuses every record.
import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import { failClosedAuditRecorder, type AuditRecorder } from "../lib/audit.js";

export interface AuditPluginOptions {
  /** An injected recorder (tests); it wins over any later `setAuditRecorder`. */
  audit?: AuditRecorder;
}

async function auditPlugin(app: FastifyInstance, options: AuditPluginOptions): Promise<void> {
  let recorder: AuditRecorder = options.audit ?? failClosedAuditRecorder;
  const locked = options.audit !== undefined;

  app.decorate("audit", {
    getter: () => recorder,
  });
  app.decorate("setAuditRecorder", (next: AuditRecorder) => {
    if (locked) {
      app.log.debug("audit recorder override in place; setAuditRecorder ignored");
      return;
    }
    recorder = next;
  });
}

export default fp(auditPlugin, { name: "nomodesk-audit", fastify: "5.x" });
