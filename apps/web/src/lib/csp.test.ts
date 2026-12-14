import { describe, expect, it } from "vitest";
import { buildCsp, makeNonce, originOf } from "./csp";

function directive(csp: string, name: string): string {
  const found = csp.split("; ").find((part) => part.startsWith(`${name} `));
  if (!found) throw new Error(`no ${name} directive in: ${csp}`);
  return found;
}

describe("content security policy", () => {
  const csp = buildCsp({ nonce: "abc123", apiUrl: "https://api.example.org/v1/" });

  it("allows scripts only from this origin and the nonce, never inline", () => {
    const scripts = directive(csp, "script-src");
    expect(scripts).toContain("'nonce-abc123'");
    expect(scripts).not.toContain("'unsafe-inline'");
    expect(scripts).not.toContain("'unsafe-eval'");
  });

  it("forbids framing", () => {
    expect(directive(csp, "frame-ancestors")).toBe("frame-ancestors 'none'");
  });

  it("limits connections to this origin and the API origin", () => {
    expect(directive(csp, "connect-src")).toBe("connect-src 'self' https://api.example.org");
  });

  it("requests nothing from a third-party origin", () => {
    const origins = csp.match(/https?:\/\/[^\s;]+/g) ?? [];
    expect(origins).toEqual(["https://api.example.org"]);
  });

  it("allows eval and websockets in development only", () => {
    const dev = buildCsp({ nonce: "n", apiUrl: "http://localhost:8080", dev: true });
    expect(directive(dev, "script-src")).toContain("'unsafe-eval'");
    expect(directive(dev, "connect-src")).toContain("ws:");
    expect(csp).not.toContain("unsafe-eval");
  });

  it("upgrades insecure requests only when asked", () => {
    expect(csp).not.toContain("upgrade-insecure-requests");
    expect(buildCsp({ nonce: "n", apiUrl: "https://a.example", upgradeInsecure: true })).toContain(
      "upgrade-insecure-requests",
    );
  });

  it("drops an unparsable API url instead of emitting it", () => {
    expect(originOf("not a url")).toBe("");
    expect(directive(buildCsp({ nonce: "n", apiUrl: "not a url" }), "connect-src")).toBe("connect-src 'self'");
  });

  it("makes a different base64 nonce every time", () => {
    const first = makeNonce();
    expect(first).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(makeNonce()).not.toBe(first);
  });
});
