// How many uploads of one practice are read, sniffed and stored at the same time (in-process, one api instance: ADR-6).
// An upload takes a slot BEFORE its body is read, so at most `active` × UPLOAD_MAX_BYTES of upload bytes per practice
// is ever held in memory (4 × 20 MB = 80 MB with the defaults). Up to `waiting` further uploads queue for a slot in
// arrival order (their bodies stay unread in the socket); beyond that the answer is 429 `rate-limited` with Retry-After.

import { PROBLEM_CODES } from "@nomodesk/shared";
import { problem } from "../../lib/problem.js";

export const UPLOADS_ACTIVE_PER_PRACTICE = 4;
export const UPLOADS_WAITING_PER_PRACTICE = 16;
export const UPLOAD_RETRY_AFTER_SECONDS = 5;

interface Lane {
  active: number;
  queue: Array<() => void>;
}

export class UploadGate {
  private readonly lanes = new Map<string, Lane>();

  constructor(
    readonly active = UPLOADS_ACTIVE_PER_PRACTICE,
    readonly waiting = UPLOADS_WAITING_PER_PRACTICE,
  ) {
    if (active < 1 || waiting < 0) throw new RangeError("an upload gate needs at least one active slot");
  }

  /** Waits for a slot of the practice; resolves to its release function, or throws 429 when the queue is full. */
  async acquire(practiceId: string): Promise<() => void> {
    const lane = this.lanes.get(practiceId) ?? { active: 0, queue: [] };
    this.lanes.set(practiceId, lane);
    if (lane.active < this.active) {
      lane.active += 1;
    } else {
      if (lane.queue.length >= this.waiting) throw problem(429, PROBLEM_CODES.rateLimited, { retryAfter: UPLOAD_RETRY_AFTER_SECONDS });
      // The slot is handed over by `release` (active stays counted), so a newcomer cannot overtake the queue.
      await new Promise<void>((resolve) => lane.queue.push(resolve));
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = lane.queue.shift();
      if (next) {
        next();
        return;
      }
      lane.active -= 1;
      if (lane.active === 0) this.lanes.delete(practiceId);
    };
  }

  /** Slots in use and uploads waiting, for one practice. */
  stats(practiceId: string): { active: number; waiting: number } {
    const lane = this.lanes.get(practiceId);
    return { active: lane?.active ?? 0, waiting: lane?.queue.length ?? 0 };
  }
}
