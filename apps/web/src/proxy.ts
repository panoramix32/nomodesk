// Next 16 name of the former middleware: runs before every HTML request and sets the nonce CSP (SPEC §2.2, AC on the
// not-found page too). The nonce travels to the render in the request headers, where Next puts it on its own scripts.
import { NextResponse, type NextRequest } from "next/server";
import { buildCsp, makeNonce } from "./lib/csp";

export function proxy(request: NextRequest): NextResponse {
  const nonce = makeNonce();
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8080";
  const csp = buildCsp({
    nonce,
    apiUrl,
    dev: process.env.NODE_ENV === "development",
    // The site and the API share a scheme in every deployment (Caddy terminates https for both).
    upgradeInsecure: apiUrl.startsWith("https://"),
  });
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("content-security-policy", csp);
  return response;
}

export const config = {
  // Pages and route handlers; not the static files, the image endpoint or prefetches.
  matcher: [
    {
      source: "/((?!_next/static|_next/image|favicon.svg|robots.txt).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
