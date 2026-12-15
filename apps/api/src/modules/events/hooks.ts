// The registry other modules use to take part in deleting an entry (SPEC §8: deleting an event removes its objects as
// well as its rows). The attachments module adds a function here instead of this module importing it.
//
// A hook runs inside the delete transaction, after the checks and the audit row and before the event row (and with it
// the attachment rows) is removed. Inside the transaction a hook only READS what it needs (the stored keys, say) and may
// write rows; it must not touch anything that cannot be rolled back. To remove something outside the database it
// returns an after-commit callback: the route runs the callbacks only once the transaction has committed, so a failure
// of a later hook, of the delete or of the COMMIT leaves every stored object in place. A hook that throws fails the delete.
//
// Registration: modules load in name order, so attachments loads BEFORE events and `app.eventDeleteHooks` does not exist
// while its plugin body runs. Register in an `onReady` hook (or at request time), never in the plugin body.
import type { FastifyInstance } from "fastify";
import type { Tx } from "../../db/client.js";

/** Runs after the delete has committed. One that throws does not stop the others and does not change the answer. */
export type AfterCommit = () => Promise<void>;

export type EventDeleteHook = (tx: Tx, eventId: string) => Promise<void | AfterCommit>;

export interface EventDeleteHooks {
  /** Adds a hook; hooks run in the order they were added. */
  add(hook: EventDeleteHook): void;
  /** Runs every hook in order and returns their after-commit callbacks; the first failure stops the run and is rethrown. */
  run(tx: Tx, eventId: string): Promise<AfterCommit[]>;
  /** How many hooks are registered. */
  readonly size: number;
}

export function createEventDeleteHooks(): EventDeleteHooks {
  const hooks: EventDeleteHook[] = [];
  return {
    add(hook) {
      hooks.push(hook);
    },
    async run(tx, eventId) {
      const callbacks: AfterCommit[] = [];
      for (const hook of hooks) {
        const after = await hook(tx, eventId);
        if (typeof after === "function") callbacks.push(after);
      }
      return callbacks;
    },
    get size() {
      return hooks.length;
    },
  };
}

/**
 * Runs the callbacks one after the other, each on its own: a failure is passed to `onError` with the callback's index and
 * never stops the rest. Call it after the transaction has committed.
 */
export async function runAfterCommit(
  callbacks: readonly AfterCommit[],
  onError: (index: number, error: unknown) => void,
): Promise<void> {
  for (const [index, callback] of callbacks.entries()) {
    try {
      await callback();
    } catch (error) {
      onError(index, error);
    }
  }
}

declare module "fastify" {
  interface FastifyInstance {
    /**
     * Hooks run when an event is deleted (T-15). Decorated by the events module, which loads after `attachments`
     * (modules load in name order): read it in an `onReady` hook or at request time, never while the plugin body runs.
     */
    eventDeleteHooks: EventDeleteHooks;
  }
}

/** Decorates `app` with the registry once; returns it. */
export function ensureEventDeleteHooks(app: FastifyInstance): EventDeleteHooks {
  if (!app.hasDecorator("eventDeleteHooks")) app.decorate("eventDeleteHooks", createEventDeleteHooks());
  return app.eventDeleteHooks;
}
