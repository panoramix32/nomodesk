// The calendar feed through Caddy on the production smoke stack (run by deploy/smoke-local.sh, never against a live
// server; SPEC §4.10, ADR-35, AC-ICAL-9): sign in as the seeded admin, create a feed with POST /me/calendar-feed,
// request its canonical URL through Caddy and stop unless the answer is 200 as text/calendar. The request carries the
// User-Agent SMOKE_FEED_LABEL, a non-secret label by which deploy/smoke-local.sh finds Caddy's log line for it.
//
// The token of the feed is a credential, even on a throwaway stack. It is written to the file SMOKE_FEED_TOKEN_FILE
// (created by the caller, mode 600) and nowhere else: never to standard output or standard error, never in an error
// message. deploy/smoke-local.sh reads it from there to check that Caddy's and the api's logs do not hold it and that the
// percent-encoded spelling of the same path is refused.
//
// Input from the environment only (no secret on the command line): SMOKE_HTTP_PORT (Caddy on 127.0.0.1),
// SMOKE_API_HOST (default api.localhost), SMOKE_ORIGIN (an allowed browser origin), SMOKE_EMAIL, SMOKE_PASSWORD,
// SMOKE_FEED_LABEL, SMOKE_FEED_TOKEN_FILE. Prints step names and statuses only. Exit 0 or 1.
import { writeFileSync } from "node:fs";
import http from "node:http";

const port = Number(process.env.SMOKE_HTTP_PORT);
const host = process.env.SMOKE_API_HOST || "api.localhost";
const origin = process.env.SMOKE_ORIGIN;
const email = process.env.SMOKE_EMAIL;
const password = process.env.SMOKE_PASSWORD;
const label = process.env.SMOKE_FEED_LABEL;
const tokenFile = process.env.SMOKE_FEED_TOKEN_FILE;

/** The path of a feed URL as the API returns it: `PUBLIC_API_URL/ical/<token>/nomodesk.ics`. */
const FEED_PATH = /\/ical\/([A-Za-z0-9_-]{43,})\/nomodesk\.ics$/;

class Failed extends Error {}
const fail = (step, why) => {
  throw new Failed(`${step}: ${why}`);
};
const say = (line) => process.stdout.write(`smoke-feed: ${line}\n`);

let cookie = "";

/** One request to Caddy on 127.0.0.1 with the Host header of the api site; the body is collected as text. */
function request(method, path, { body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        method,
        path,
        timeout: 30_000,
        headers: {
          Host: `${host}:${port}`,
          Origin: origin,
          ...(cookie ? { Cookie: cookie } : {}),
          ...(body ? { "Content-Length": String(body.length) } : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString("utf8") }));
        res.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

async function main() {
  if (!port || !origin || !email || !password || !label || !tokenFile) {
    fail("setup", "SMOKE_HTTP_PORT, SMOKE_ORIGIN, SMOKE_EMAIL, SMOKE_PASSWORD, SMOKE_FEED_LABEL and SMOKE_FEED_TOKEN_FILE are required");
  }

  const signIn = await request("POST", "/auth/sign-in/email", {
    body: Buffer.from(JSON.stringify({ email, password })),
    headers: { "Content-Type": "application/json" },
  });
  if (signIn.status !== 200) fail("sign-in", `HTTP ${signIn.status}, expected 200`);
  cookie = (signIn.headers["set-cookie"] ?? []).map((line) => line.split(";")[0]).join("; ");
  if (!cookie) fail("sign-in", "no session cookie");
  say("ok sign-in");

  const created = await request("POST", "/me/calendar-feed");
  if (created.status !== 201) fail("create feed", `HTTP ${created.status}, expected 201`);
  let url = "";
  try {
    url = String(JSON.parse(created.body).url ?? "");
  } catch {
    fail("create feed", "the answer is not JSON");
  }
  const match = FEED_PATH.exec(url);
  if (!match) fail("create feed", "the answer holds no URL of the form /ical/<token>/nomodesk.ics");
  const secret = match[1];
  writeFileSync(tokenFile, secret, { mode: 0o600 });
  say("ok feed created with POST /me/calendar-feed");

  // The canonical spelling, through Caddy, labelled so that its access-log line can be found.
  const served = await request("GET", `/ical/${secret}/nomodesk.ics`, { headers: { "User-Agent": label } });
  if (served.status !== 200) fail("feed", `HTTP ${served.status} for the canonical feed path, expected 200`);
  const type = String(served.headers["content-type"] ?? "");
  if (!type.startsWith("text/calendar")) fail("feed", "the canonical feed path did not answer as text/calendar");
  if (!served.body.startsWith("BEGIN:VCALENDAR")) fail("feed", "the body is not a calendar");
  say("ok canonical feed path answered 200 as text/calendar");
}

main().then(
  () => process.exit(0),
  (error) => {
    const what = error instanceof Failed ? error.message : `unexpected ${error?.code ?? error?.name ?? "error"}`;
    process.stdout.write(`smoke-feed FAILED at ${what}\n`);
    process.exit(1);
  },
);
