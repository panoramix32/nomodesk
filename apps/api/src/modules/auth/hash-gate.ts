// A process-wide bound on password hashing (release security review, SEC-1). Every Argon2id hash or verification of
// the API (sign-in, including the dummy hash Better Auth runs for an unknown email, reset, change password) takes a slot
// first, so a burst of unauthenticated requests cannot hold more than `concurrency` × 19 MiB of hashing memory or queue
// unbounded CPU work. A request beyond `concurrency` running and `queue` waiting, or one that has waited `maxWaitMs`,
// is answered 429 `rate-limited` with Retry-After at once and runs no hash. In process memory, like the other
// counters (one API instance, ADR-6).
import { PROBLEM_CODES, problem } from "../../lib/problem.js";

export interface HashGateOptions {
  /** Hashes running at the same time. */
  concurrency: number;
  /** Hashes allowed to wait for a slot; one more is refused at once. */
  queue: number;
  /** How long a waiting hash may wait before it is refused. */
  maxWaitMs: number;
  /** Retry-After of a refusal, in seconds. */
  retryAfterSeconds: number;
}

export interface HashGate {
  run<T>(fn: () => Promise<T>): Promise<T>;
  /** Hashes running now (tests, diagnostics). */
  readonly active: () => number;
  /** Hashes waiting now (tests, diagnostics). */
  readonly waiting: () => number;
}

export function createHashGate(options: HashGateOptions): HashGate {
  for (const key of ["concurrency", "maxWaitMs", "retryAfterSeconds"] as const) {
    if (!Number.isInteger(options[key]) || options[key] < 1) throw new RangeError(`hash gate: ${key} must be a positive integer`);
  }
  if (!Number.isInteger(options.queue) || options.queue < 0) throw new RangeError("hash gate: queue must be a non-negative integer");

  let active = 0;
  const waiters: Array<{ grant: () => void }> = [];
  const busy = () => problem(429, PROBLEM_CODES.rateLimited, { retryAfter: options.retryAfterSeconds });

  const release = () => {
    const next = waiters.shift();
    if (next) next.grant();
    else active -= 1;
  };

  const acquire = (): Promise<void> => {
    if (active < options.concurrency) {
      active += 1;
      return Promise.resolve();
    }
    if (waiters.length >= options.queue) return Promise.reject(busy());
    return new Promise<void>((resolve, reject) => {
      const waiter = {
        // The slot passes from the releasing hash to this one: `active` stays the same.
        grant: () => {
          clearTimeout(timer);
          resolve();
        },
      };
      const timer = setTimeout(() => {
        const at = waiters.indexOf(waiter);
        if (at !== -1) waiters.splice(at, 1);
        reject(busy());
      }, options.maxWaitMs);
      timer.unref?.();
      waiters.push(waiter);
    });
  };

  return {
    async run(fn) {
      await acquire();
      try {
        return await fn();
      } finally {
        release();
      }
    },
    active: () => active,
    waiting: () => waiters.length,
  };
}
