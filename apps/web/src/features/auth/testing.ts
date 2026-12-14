// Fixtures shared by the builder tests of the auth, account and shell components (not imported by app code).
import type { MeResponse } from "@nomodesk/shared";
import { http, HttpResponse } from "msw";
import { API_URL } from "@/lib/api";

export function meFixture(overrides: { firstLogin?: boolean } = {}): MeResponse {
  return {
    person: {
      id: "00000000-0000-4000-8000-000000000001",
      kind: "user",
      fullName: "Test Person",
      initials: "TP",
      roleTitle: "Partner",
      office: "Centre",
      email: "test.person@office.example",
      defaultRateCents: 12000,
      isAdmin: true,
      active: true,
    },
    practice: { id: "00000000-0000-4000-8000-000000000002", name: "Test Practice", timezone: "Europe/Athens" },
    firstLogin: overrides.firstLogin ?? false,
  };
}

export function problemResponse(status: number, code: string) {
  return HttpResponse.json(
    { type: "about:blank", title: `HTTP ${status}`, status, code, requestId: "req-test" },
    { status, headers: { "content-type": "application/problem+json" } },
  );
}

export const meHandler = (me: MeResponse = meFixture()) => http.get(`${API_URL}/me`, () => HttpResponse.json(me));

export const configHandler = (flags: { demoMode?: boolean; mailEnabled?: boolean } = {}) =>
  http.get(`${API_URL}/config`, () =>
    HttpResponse.json({ demoMode: flags.demoMode ?? false, mailEnabled: flags.mailEnabled ?? true, version: "test" }),
  );
