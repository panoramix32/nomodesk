// The Idempotency-Key of a draft (SPEC §4.2, §4.6). One key belongs to one draft and the request body it was made for:
// sending the same body again (a save whose answer was lost, the "not there, save it" answer) sends the same key, so the server
// answers from the stored result and holds one entry; any other body is another write and gets a new key. The key lives in
// memory next to the draft (drafts.ts), never in browser storage, the address or a log, and a reload drops it with the draft.
import { newIdempotencyKey } from "@nomodesk/shared";
import type { CreateEventRequest } from "@nomodesk/shared";

/** A key together with the serialised request it was made for. */
export interface DraftKey {
  key: string;
  body: string;
}

/** The serialised request: two requests are the same write when these strings are equal. */
export const serialiseRequest = (request: CreateEventRequest): string => JSON.stringify(request);

/** The key for sending `request`: the kept one when its body is unchanged, otherwise a new key (and a new pair to keep). */
export function keyFor(kept: DraftKey | null, request: CreateEventRequest): DraftKey {
  const body = serialiseRequest(request);
  return kept && kept.body === body ? kept : { key: newIdempotencyKey(), body };
}
