// Wave 4 acceptance, Ευρετήριο: a failed resend of an invitation and the matter counts on Κατηγορίες. Component level: the
// sections are rendered by their route path inside `app/(app)/settings/layout` inside the signed-in layout, with the demo
// seed and the administration routes served by MSW (fixtures/demo-api-w3-admin.ts). Over them this file answers what the
// criteria need and the fixture does not know: an invited user whose invitation is pending, a resend that fails and then
// works, and a category list that carries `matterCount`.
import { UserListResponse, UserSchema } from "@nomodesk/shared";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { server } from "../setup/server";
import { USERS, EXTERNALS } from "../fixtures/demo-data";
import { API, categoriesResponse, person, problem } from "../fixtures/demo-api";
import { installAdminApi } from "../fixtures/demo-api-w3-admin";
import { main, norm, smallestElementWith, within } from "../fixtures/dom";
import { renderRouteW3 } from "../fixtures/route-w3-admin";
import { usePinnedBrowserClock } from "../fixtures/w2-dom";

vi.mock("next/navigation", async () => (await import("../fixtures/route")).navigationModule);

async function mount(url: string): Promise<void> {
  const rendered = await renderRouteW3(url);
  expect(rendered.found, `a page exists at ${url}`).toBe(true);
  await screen.findByRole("navigation", { name: "Κύρια πλοήγηση" });
}

const INVITED = UserSchema.parse({
  id: "00000009-0000-4000-8000-0000000000d1",
  kind: "user",
  fullName: "Γιώργος Δήμου",
  initials: "ΓΔ",
  roleTitle: "Δικηγόρος",
  office: null,
  email: "giorgos.dimou@example.test",
  defaultRateCents: 9_000,
  isAdmin: false,
  active: true,
  invitePending: true,
});

describe("Ευρετήριο › Χρήστες και αμοιβές, the invitation of a user who has not set a password", () => {
  usePinnedBrowserClock();

  it("AC-ADMIN-18: 'Επαναποστολή πρόσκλησης' answered 502 mail.failed keeps an alert 'Το email δεν στάλθηκε' with a retry button in the dialog, never says 'Η πρόσκληση στάλθηκε ξανά', and after a retry answered 204 the alert is gone and the dialog says it", async () => {
    installAdminApi();
    let resends = 0;
    server.use(
      http.get(`${API}/users`, () =>
        HttpResponse.json(
          UserListResponse.parse({
            users: [...USERS.map((u) => ({ ...person(u.id), invitePending: false })), INVITED],
            externals: EXTERNALS.map((x) => person(x.id)),
          }),
        ),
      ),
      http.post(`${API}/users/${INVITED.id}/resend-invite`, () => {
        resends += 1;
        return resends === 1 ? problem(502, "mail.failed") : new HttpResponse(null, { status: 204 });
      }),
    );
    await mount("/settings/users");
    await userEvent.click(await within(main()).findByRole("button", { name: "Επεξεργασία: Γιώργος Δήμου" }));
    const dialog = await screen.findByRole("dialog", { name: "Χρήστης: Γιώργος Δήμου" });

    await userEvent.click(within(dialog).getByRole("button", { name: "Επαναποστολή πρόσκλησης" }));
    await waitFor(() => expect(resends).toBe(1));
    const failed = (): HTMLElement | undefined => within(dialog).queryAllByRole("alert").find((alert) => norm(alert.textContent).includes("Το email δεν στάλθηκε"));
    await waitFor(() => expect(failed(), "an alert inside the dialog says 'Το email δεν στάλθηκε'").toBeDefined());
    const retry = within(failed() as HTMLElement).getByRole("button", { name: /^Δοκιμ(ή|άστε) ξανά/ });
    expect(norm(dialog.textContent), "a failed resend never says it was sent").not.toContain("Η πρόσκληση στάλθηκε ξανά");
    expect(failed(), "the alert stays").toBeDefined();

    await userEvent.click(retry);
    await waitFor(() => expect(resends).toBe(2));
    await waitFor(() => expect(failed(), "the alert is gone after the retry").toBeUndefined());
    await waitFor(() => expect(norm(dialog.textContent)).toContain("Η πρόσκληση στάλθηκε ξανά"));
  });
});

describe("Ευρετήριο › Κατηγορίες, the matter counts", () => {
  usePinnedBrowserClock();

  it("AC-ADMIN-20: NP sees the rows of the first 3 categories read '0 φάκελοι', '1 φάκελος' and '4 φάκελοι' before the count of their templates, and the section asks no /register, /clients or /lookup", async () => {
    const api = installAdminApi({ user: "NP" });
    const listed = categoriesResponse().categories;
    const counts = listed.map((_, index) => [0, 1, 4][index] ?? 2);
    server.use(http.get(`${API}/categories`, () => HttpResponse.json({ categories: listed.map((category, index) => ({ ...category, matterCount: counts[index] })) })));
    await mount("/settings/categories");

    const countText = (n: number): string => (n === 1 ? "1 φάκελος" : `${n} φάκελοι`);
    const templatesText = (n: number): string => (n === 0 ? "χωρίς πρότυπο" : n === 1 ? "1 πρότυπο" : `${n} πρότυπα`);
    await within(main()).findAllByText(listed[0]!.name);
    for (const [index, category] of listed.slice(0, 3).entries()) {
      const templates = api.templates.filter((template) => template.categoryId === category.id && !template.archived).length;
      const expected = `${countText(counts[index]!)} · ${templatesText(templates)}`;
      await waitFor(() => expect(smallestElementWith(main(), [category.name, expected]), `the row of ${category.name} reads "${expected}"`).not.toBeNull());
    }
    expect(api.requests.filter((request) => /^GET \/(register|clients|lookup)/.test(request)), "no request to /register, /clients or /lookup").toEqual([]);
  });
});
