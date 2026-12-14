// HTTP helpers of the acceptance tests: Set-Cookie parsing, the sign-in call and a cookie-carrying request, all through
// `app.inject` (the public surface). Nothing here knows which library serves /auth/*.
import type { FastifyInstance, LightMyRequestResponse } from "fastify";

/** The browser origin the API trusts when a test sets no CORS_ORIGINS (the origin of PUBLIC_WEB_URL). */
export const WEB_ORIGIN = "http://localhost:3000";

export interface SetCookie {
  name: string;
  value: string;
  /** Lower-case attribute names; flags have the value `true`. */
  attributes: Record<string, string | true>;
  raw: string;
}

export function setCookies(res: Pick<LightMyRequestResponse, "headers">): SetCookie[] {
  const header = res.headers["set-cookie"];
  const lines = header === undefined ? [] : Array.isArray(header) ? header : [header];
  return lines.map((raw) => {
    const [pair = "", ...rest] = raw.split(";").map((part) => part.trim());
    const eq = pair.indexOf("=");
    const attributes: Record<string, string | true> = {};
    for (const attribute of rest) {
      const at = attribute.indexOf("=");
      if (at === -1) attributes[attribute.toLowerCase()] = true;
      else attributes[attribute.slice(0, at).toLowerCase()] = attribute.slice(at + 1);
    }
    return { name: pair.slice(0, eq), value: pair.slice(eq + 1), attributes, raw };
  });
}

/** The session cookie of a sign-in answer: the one carrying a value, preferring a name that mentions the session. */
export function sessionCookie(res: Pick<LightMyRequestResponse, "headers">): SetCookie | null {
  const live = setCookies(res).filter((c) => c.value !== "" && c.attributes["max-age"] !== "0");
  return live.find((c) => /session/i.test(c.name) && !/data/i.test(c.name)) ?? live[0] ?? null;
}

/** `name=value` for a Cookie request header. */
export function cookieHeader(cookie: SetCookie): string {
  return `${cookie.name}=${cookie.value}`;
}

export interface SignInOptions {
  remoteAddress?: string;
  origin?: string;
}

export function signInRequest(app: FastifyInstance, email: string, password: string, options: SignInOptions = {}) {
  return app.inject({
    method: "POST",
    url: "/auth/sign-in/email",
    headers: { origin: options.origin ?? WEB_ORIGIN, "content-type": "application/json" },
    payload: { email, password },
    ...(options.remoteAddress ? { remoteAddress: options.remoteAddress } : {}),
  });
}

export interface Signed {
  /** The sign-in answer. */
  res: LightMyRequestResponse;
  cookie: SetCookie | null;
  /** `Cookie` header value for later requests, or "" when no cookie was set. */
  header: string;
}

export async function signIn(
  app: FastifyInstance,
  email: string,
  password: string,
  options: SignInOptions = {},
): Promise<Signed> {
  const res = await signInRequest(app, email, password, options);
  const cookie = sessionCookie(res);
  return { res, cookie, header: cookie ? cookieHeader(cookie) : "" };
}

/** A request made with a session cookie; state-changing methods carry the trusted Origin, as a browser would. */
export function withCookie(
  app: FastifyInstance,
  header: string,
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  url: string,
  payload?: unknown,
  extra: { remoteAddress?: string } = {},
) {
  return app.inject({
    method,
    url,
    headers: {
      cookie: header,
      ...(method === "GET" ? {} : { origin: WEB_ORIGIN, "content-type": "application/json" }),
    },
    ...(payload === undefined ? {} : { payload: payload as object }),
    ...(extra.remoteAddress ? { remoteAddress: extra.remoteAddress } : {}),
  });
}

/** A JSON body parsed leniently: null when the body is empty or not JSON. */
export function jsonOf(res: Pick<LightMyRequestResponse, "body">): unknown {
  try {
    return res.body === "" ? null : JSON.parse(res.body);
  } catch {
    return null;
  }
}

/** The body of an error answer without the per-request id, for "identical answers" comparisons. */
export function bodyWithoutRequestId(res: Pick<LightMyRequestResponse, "body">): unknown {
  const body = jsonOf(res);
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const { requestId: _requestId, ...rest } = body as Record<string, unknown>;
    return rest;
  }
  return body;
}
