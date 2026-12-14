// An in-memory AuditRecorder for tests: keeps every entry and can be told to fail, to prove fail-closed behaviour.
import type { AuditEntry, AuditRecorder } from "../../src/lib/audit.js";
import type { Db, Tx } from "../../src/db/client.js";

export class RecordingAudit implements AuditRecorder {
  readonly entries: AuditEntry[] = [];
  /** When set, every record() rejects with this error and nothing is kept. */
  failWith: Error | null = null;

  async record(_db: Db | Tx, entry: AuditEntry): Promise<void> {
    if (this.failWith) throw this.failWith;
    this.entries.push(structuredClone(entry));
  }

  /** Makes the next and every later record() fail until `succeed()`. */
  fail(error: Error = new Error("audit insert failed (test)")): this {
    this.failWith = error;
    return this;
  }

  succeed(): this {
    this.failWith = null;
    return this;
  }

  clear(): void {
    this.entries.length = 0;
  }

  byAction(action: AuditEntry["action"]): AuditEntry[] {
    return this.entries.filter((e) => e.action === action);
  }

  last(): AuditEntry | undefined {
    return this.entries.at(-1);
  }
}
