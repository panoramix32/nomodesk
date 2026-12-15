// The access-log filter of docker/Caddyfile, applied the way Caddy 2.11 applies it: the `request>uri regexp` lines are
// merged into one multi_regexp filter and run in order with Go's ReplaceAllString (the patterns use nothing where RE2
// and JavaScript differ). The real Caddy is exercised by deploy/smoke-local.sh in the CI prod job.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const caddyfile = readFileSync(new URL("../../../../docker/Caddyfile", import.meta.url), "utf8");

function uriFilters(): Array<{ pattern: RegExp; value: string }> {
  return [...caddyfile.matchAll(/^\s*request>uri\s+regexp\s+"([^"]*)"\s+"([^"]*)"\s*$/gm)].map((m) => ({
    pattern: new RegExp(m[1] as string, "g"),
    value: m[2] as string,
  }));
}

const logged = (uri: string) => uriFilters().reduce((text, { pattern, value }) => text.replace(pattern, value), uri);

describe("Caddy access-log filter", () => {
  it("has the two uri filters", () => {
    expect(uriFilters()).toHaveLength(2);
  });

  it("replaces the token segment of a feed URL with a fixed marker", () => {
    const segment = "fake_feed-segment_for_the_test";
    expect(logged(`/ical/${segment}/nomodesk.ics`)).toBe("/ical/REDACTED/nomodesk.ics");
    expect(logged(`/ical/${segment}`)).toBe("/ical/REDACTED");
    expect(logged(`/ical/${segment}/nomodesk.ics?x=1`)).toBe("/ical/REDACTED/nomodesk.ics?REDACTED");
  });

  it("cuts every query string and leaves other paths alone", () => {
    expect(logged("/reset-password?token=abc")).toBe("/reset-password?REDACTED");
    expect(logged("/search?q=client-name")).toBe("/search?REDACTED");
    expect(logged("/matters/123/timeline")).toBe("/matters/123/timeline");
    expect(logged("/calendar/ical")).toBe("/calendar/ical");
  });
});
