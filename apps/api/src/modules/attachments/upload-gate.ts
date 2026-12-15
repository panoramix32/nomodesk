// How many uploads of one practice are read, sniffed and stored at the same time (in-process, one api instance: ADR-6).
//
// An upload takes a slot BEFORE its body is read, so at most `active` × UPLOAD_MAX_BYTES of upload bytes per practice
// is held in memory (4 × 20 MB = 80 MB with the defaults). Up to `waiting` more uploads queue for a slot in arrival
// order (their bodies stay unread in the socket).
//
// A slot can never leak: it is released exactly once (release is idempotent) by whichever comes first of
//   - the handler finishing (`release()` in its finally),
//   - the upload's abort signal (the client went away while it was queued or while its body was being read),
//   - the lease deadline (`leaseMs`, a backstop far above the body deadlines and the storage timeouts).
// A queued upload whose signal aborts is removed from the queue at once and never takes a turn; one that is not
// admitted within `queueWaitMs` is refused with 429 `rate-limited` and Retry-After.
//
// Every number lives in UPLOAD_LIMITS. They are code constants, not environment variables: they bound one process's
// memory and connection use and only need to change with UPLOAD_MAX_BYTES (T-29 may promote them if operations ask).
import { PROBLEM_CODES } from "@nomodesk/shared";
import { problem } from "../../lib/problem.js";

export interface UploadLimits {
  /** Uploads of one practice whose body is read and stored at the same time. */
  active: number;
  /** Uploads of one practice that may wait for a slot; beyond that the answer is 429. */
  waiting: number;
  /** How long an upload may wait for a slot before it is refused with 429. */
  queueWaitMs: number;
  /** How long the body of an admitted upload may go without a byte arriving before the request is dropped. */
  bodyIdleMs: number;
  /** How long the body of an admitted upload may take in total before the request is dropped. */
  bodyTotalMs: number;
  /** The longest a slot is held, whatever happens (body, sniffing, storage, database); then it is released anyway. */
  leaseMs: number;
  /** Retry-After of the 429 answers, in seconds. */
  retryAfterSeconds: number;
}

export const UPLOAD_LIMITS: Readonly<UploadLimits> = Object.freeze({
  active: 4,
  waiting: 16,
  queueWaitMs: 30_000,
  bodyIdleMs: 20_000,
  bodyTotalMs: 300_000,
  leaseMs: 420_000,
  retryAfterSeconds: 5,
});

export const UPLOADS_ACTIVE_PER_PRACTICE = UPLOAD_LIMITS.active;
export const UPLOADS_WAITING_PER_PRACTICE = UPLOAD_LIMITS.waiting;

/** Why an upload stopped without an answer: the client went away, or its body stalled or took too long. */
export type InterruptReason = "client-aborted" | "body-idle-timeout" | "body-total-timeout";

export class UploadInterrupted extends Error {
  constructor(readonly reason: InterruptReason) {
    super(`upload ${reason}`);
    this.name = "UploadInterrupted";
  }
}

export interface UploadSlot {
  /** Gives the slot back (to the next waiter, in arrival order). Calling it again does nothing. */
  release(): void;
}

interface Waiter {
  /** False once the client is known to be gone (its close event may still be on the way). */
  wanted(): boolean;
  admit(): void;
  cancel(error: Error): void;
}

interface Lane {
  active: number;
  queue: Waiter[];
}

export interface GateStats {
  active: number;
  waiting: number;
  /** Slots handed out since the gate was built. */
  admitted: number;
  /** Slots taken back by the lease deadline. */
  expired: number;
}

const unref = (timer: NodeJS.Timeout): NodeJS.Timeout => {
  timer.unref();
  return timer;
};

export class UploadGate {
  readonly limits: UploadLimits;
  private readonly lanes = new Map<string, Lane>();
  private readonly counters = new Map<string, { admitted: number; expired: number }>();

  constructor(
    limits: Partial<UploadLimits> = {},
    private readonly onLeaseExpired: (practiceId: string) => void = () => {},
  ) {
    this.limits = { ...UPLOAD_LIMITS };
    this.configure(limits);
  }

  /** Changes the limits (tests use short deadlines); applies to uploads that arrive afterwards. */
  configure(limits: Partial<UploadLimits>): void {
    const next = { ...this.limits, ...limits };
    if (next.active < 1 || next.waiting < 0) throw new RangeError("an upload gate needs at least one active slot");
    Object.assign(this.limits, next);
  }

  private lane(practiceId: string): Lane {
    let lane = this.lanes.get(practiceId);
    if (!lane) {
      lane = { active: 0, queue: [] };
      this.lanes.set(practiceId, lane);
    }
    return lane;
  }

  private counter(practiceId: string) {
    let counter = this.counters.get(practiceId);
    if (!counter) {
      counter = { admitted: 0, expired: 0 };
      this.counters.set(practiceId, counter);
    }
    return counter;
  }

  /** A slot already counted in `lane.active`, released exactly once by release, abort or lease deadline. */
  private slot(practiceId: string, lane: Lane, signal?: AbortSignal): UploadSlot {
    this.counter(practiceId).admitted += 1;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      clearTimeout(lease);
      signal?.removeEventListener("abort", release);
      for (let next = lane.queue.shift(); next; next = lane.queue.shift()) {
        if (next.wanted()) {
          next.admit();
          return;
        }
        next.cancel(new UploadInterrupted("client-aborted"));
      }
      lane.active -= 1;
      if (lane.active === 0 && lane.queue.length === 0) this.lanes.delete(practiceId);
    };
    const lease = unref(
      setTimeout(() => {
        if (released) return;
        this.counter(practiceId).expired += 1;
        release();
        this.onLeaseExpired(practiceId);
      }, this.limits.leaseMs),
    );
    signal?.addEventListener("abort", release, { once: true });
    return { release };
  }

  /**
   * Waits for a slot of the practice. `wanted` is asked again when a slot is handed over, so a waiter whose client is
   * already known to be gone is skipped even before its close event arrives. Rejects with `UploadInterrupted("client-aborted")` when `signal` aborts first
   * (the waiter leaves the queue at once), and with 429 `rate-limited` when the queue is full or the wait too long.
   */
  acquire(practiceId: string, signal?: AbortSignal, wanted: () => boolean = () => true): Promise<UploadSlot> {
    if (signal?.aborted || !wanted()) return Promise.reject(new UploadInterrupted("client-aborted"));
    const lane = this.lane(practiceId);
    if (lane.active < this.limits.active) {
      lane.active += 1;
      return Promise.resolve(this.slot(practiceId, lane, signal));
    }
    if (lane.queue.length >= this.limits.waiting) return Promise.reject(this.tooMany());
    return new Promise<UploadSlot>((resolve, reject) => {
      const leave = () => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        const index = lane.queue.indexOf(waiter);
        if (index >= 0) lane.queue.splice(index, 1);
      };
      const onAbort = () => waiter.cancel(new UploadInterrupted("client-aborted"));
      const waiter: Waiter = {
        wanted: () => !signal?.aborted && wanted(),
        // The releasing slot hands its place over: `lane.active` stays counted, so nobody overtakes the queue.
        admit: () => {
          leave();
          resolve(this.slot(practiceId, lane, signal));
        },
        cancel: (error) => {
          leave();
          reject(error);
        },
      };
      const timer = unref(setTimeout(() => waiter.cancel(this.tooMany()), this.limits.queueWaitMs));
      signal?.addEventListener("abort", onAbort, { once: true });
      lane.queue.push(waiter);
    });
  }

  private tooMany() {
    return problem(429, PROBLEM_CODES.rateLimited, { retryAfter: this.limits.retryAfterSeconds });
  }

  /** Counters of one practice, or the totals of every practice: numbers only, nothing about the uploads themselves. */
  stats(practiceId?: string): GateStats {
    const lanes = practiceId === undefined ? [...this.lanes.values()] : [this.lanes.get(practiceId)].filter((l) => l !== undefined);
    const counters =
      practiceId === undefined ? [...this.counters.values()] : [this.counters.get(practiceId)].filter((c) => c !== undefined);
    return {
      active: lanes.reduce((n, lane) => n + lane.active, 0),
      waiting: lanes.reduce((n, lane) => n + lane.queue.length, 0),
      admitted: counters.reduce((n, c) => n + c.admitted, 0),
      expired: counters.reduce((n, c) => n + c.expired, 0),
    };
  }
}
