// Wave 4 mocked API: the answers of the stored-by-key routes. It is laid over a wave 2 (or wave 3) install and keeps, for
// the two routes that carry the Idempotency-Key header (`POST /actions/:actionId/quick-time` and
// `POST /matters/:matterId/events`), what a real API would keep: the answer of the first request under a key, which a later
// request with the same key gets again without the write being made a second time. It records, for every request to those
// two routes, the header the page sent and the body. It can store a write and then drop the connection without an answer, can
// refuse the first entry with 400, and can fail the read of the timeline until the stored entry is asked for again.
// The writes themselves are the ones of the installed fixture: this file only decides, per request, whether to run them.
// Install it after the wave 2 or wave 3 fixture (a later `server.use` answers first).
import { PROBLEM_CODES } from "@nomodesk/shared";
import { HttpResponse, RequestHandler, getResponse, http } from "msw";
import { server } from "../setup/server";
import { API, practiceSummary, problem } from "./demo-api";

/** The key format of SPEC §5.5: 16 to 64 characters of A-Z a-z 0-9 - _ . */
export const KEY_FORMAT = /^[A-Za-z0-9_-]{16,64}$/;

/** The header as text a matcher can read: a request without the header reads as this sentence, which no key format matches. */
export const keyText = (write: SeenWrite): string => write.key ?? "(no Idempotency-Key header)";

export interface SeenWrite {
  /** The value of the Idempotency-Key header, null when the request carried none. */
  key: string | null;
  /** The JSON body of the request. */
  body: unknown;
  /** What the API did with it. */
  outcome: "written" | "replayed" | "dropped" | "refused";
}

export interface KeyedApiOptions {
  /** The first quick-time request is written and stored, and the connection is dropped without an answer. */
  dropFirstQuickTime?: boolean;
  /** The first entry request is written and stored, the connection is dropped, and the timeline read fails until the entry is asked for again. */
  dropFirstEvent?: boolean;
  /** The first entry request is refused with 400 and nothing is written or stored. */
  refuseFirstEvent?: boolean;
}

export interface KeyedApi {
  /** Every request to `POST /actions/:actionId/quick-time`, in order. */
  quickTime: SeenWrite[];
  /** Every request to `POST /matters/:matterId/events`, in order. */
  eventCreate: SeenWrite[];
}

interface Stored {
  status: number;
  text: string;
}

export function installKeyedApi(options: KeyedApiOptions = {}): KeyedApi {
  const seen: KeyedApi = { quickTime: [], eventCreate: [] };
  /** The handlers that were installed before these: the fixture's own routes, which do the writes. */
  const below: RequestHandler[] = server.listHandlers().filter((handler): handler is RequestHandler => handler instanceof RequestHandler);
  const mine: RequestHandler[] = [];
  const quickStored = new Map<string, Stored>();
  const eventStored = new Map<string, Stored>();
  let quickDropped = false;
  let eventDropped = false;
  let eventRefused = false;
  let timelineDown = false;

  /** The answer the handlers installed before these would give: the fixture's own write. */
  const delegate = async (request: Request): Promise<Response> => {
    const answer = await getResponse(below, request);
    if (!answer) throw new Error(`no handler for ${request.method} ${request.url}`);
    return answer;
  };
  const replay = (stored: Stored): Response =>
    new HttpResponse(stored.text, { status: stored.status, headers: { "content-type": "application/json" } });
  const remember = async (answer: Response): Promise<Stored> => ({ status: answer.status, text: await answer.clone().text() });

  mine.push(
    http.post(`${API}/actions/:actionId/quick-time`, async ({ request, params }) => {
      const key = request.headers.get("idempotency-key");
      const body: unknown = await request.clone().json().catch(() => null);
      const slot = `${String(params.actionId)}|${key ?? ""}`;
      const stored = key ? quickStored.get(slot) : undefined;
      if (stored) {
        seen.quickTime.push({ key, body, outcome: "replayed" });
        return replay(stored);
      }
      const answer = await delegate(request);
      if (key && answer.ok) quickStored.set(slot, await remember(answer));
      if (options.dropFirstQuickTime && !quickDropped) {
        quickDropped = true;
        seen.quickTime.push({ key, body, outcome: "dropped" });
        return HttpResponse.error();
      }
      seen.quickTime.push({ key, body, outcome: "written" });
      return answer;
    }),
    http.post(`${API}/matters/:matterId/events`, async ({ request, params }) => {
      const key = request.headers.get("idempotency-key");
      const body: unknown = await request.clone().json().catch(() => null);
      const slot = `${String(params.matterId)}|${key ?? ""}`;
      const stored = key ? eventStored.get(slot) : undefined;
      if (stored) {
        timelineDown = false;
        seen.eventCreate.push({ key, body, outcome: "replayed" });
        return replay(stored);
      }
      if (options.refuseFirstEvent && !eventRefused) {
        eventRefused = true;
        seen.eventCreate.push({ key, body, outcome: "refused" });
        return problem(400, PROBLEM_CODES.validation);
      }
      const answer = await delegate(request);
      if (key && answer.ok) eventStored.set(slot, await remember(answer));
      if (options.dropFirstEvent && !eventDropped) {
        eventDropped = true;
        timelineDown = true;
        seen.eventCreate.push({ key, body, outcome: "dropped" });
        return HttpResponse.error();
      }
      seen.eventCreate.push({ key, body, outcome: "written" });
      return answer;
    }),
    http.get(`${API}/matters/:matterId/events`, async ({ request }) => {
      if (timelineDown) return problem(500, PROBLEM_CODES.internal);
      return delegate(request);
    }),
  );
  server.use(...mine);
  return seen;
}

/**
 * A practice as `create-admin` leaves it: no category, no template, and a summary that counts 0 of each (the matters and the
 * clients of the demo seed stay, they are not what the screens under test read). Install it after the wave 2 fixture.
 */
export function installEmptyPractice(): void {
  const summary = practiceSummary();
  server.use(
    http.get(`${API}/categories`, () => HttpResponse.json({ categories: [] })),
    http.get(`${API}/templates`, () => HttpResponse.json({ templates: [] })),
    http.get(`${API}/practice/summary`, () =>
      HttpResponse.json({ ...summary, categoryNames: [], templateNames: [], counts: { ...summary.counts, categories: 0, templates: 0 } }),
    ),
  );
}
