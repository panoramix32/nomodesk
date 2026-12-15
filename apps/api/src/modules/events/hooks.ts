// The registry other modules use to take part in deleting an entry (SPEC §8: deleting an event removes its objects as
// well as its rows). The attachments module adds a function here instead of this module importing it. A hook runs
// inside the delete transaction, before the event row (and with it the attachment rows) is removed, so it can still
// read what it needs; a hook that throws fails the delete and nothing is removed.
import type { FastifyInstance } from "fastify";
import type { Tx } from "../../db/client.js";

export type EventDeleteHook = (tx: Tx, eventId: string) => Promise<void>;

export interface EventDeleteHooks {
  /** Adds a hook; hooks run in the order they were added. */
  add(hook: EventDeleteHook): void;
  /** Runs every hook in order; the first failure stops the run and is rethrown. */
  run(tx: Tx, eventId: string): Promise<void>;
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
      for (const hook of hooks) await hook(tx, eventId);
    },
    get size() {
      return hooks.length;
    },
  };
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
