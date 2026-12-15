// Builder tests of the users section: what each role, answer and failure leaves on the screen and in the requests.
import { PROBLEM_CODES, UserSchema } from "@nomodesk/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { API, ids, meResponse, person, problem } from "../../../../test/fixtures/demo-api";
import { installAdminApi } from "../../../../test/fixtures/demo-api-w3-admin";
import { renderRouteW3 } from "../../../../test/fixtures/route-w3-admin";
import { server } from "../../../../test/setup/server";

vi.mock("next/navigation", async () => (await import("../../../../test/fixtures/route")).navigationModule);

async function open(options: { user?: "MT" | "NP"; mailEnabled?: boolean } = {}) {
  const api = installAdminApi({
    user: options.user ?? "MT",
    ...(options.mailEnabled === undefined ? {} : { mailEnabled: options.mailEnabled }),
  });
  const rendered = await renderRouteW3("/settings/users");
  expect(rendered.found).toBe(true);
  await screen.findByRole("link", { name: "Πρότυπα" });
  await screen.findAllByText("Νίκος Παπαδάκης");
  return api;
}

const rowOf = (name: string): HTMLElement => {
  const row = screen.getAllByRole("row").find((candidate) => candidate.textContent?.includes(name));
  expect(row).toBeDefined();
  return row as HTMLElement;
};

async function openEdit(name: string) {
  await userEvent.click(within(rowOf(name)).getByRole("button", { name: /^Επεξεργασία/ }));
  return screen.findByRole("dialog");
}

const invitedUser = (fullName: string, email: string) =>
  UserSchema.parse({ ...person("KM"), id: ids.person("ZZ"), fullName, email, invitePending: true });

async function fillInvite(fullName = "Γιώργος Νέος", email = "g.neos@theodoridou-law.example") {
  await userEvent.click(screen.getByRole("button", { name: /^Πρόσκληση χρήστη/ }));
  const dialog = await screen.findByRole("dialog");
  await userEvent.type(within(dialog).getByLabelText(/^Ονοματεπώνυμο/), fullName);
  await userEvent.type(within(dialog).getByLabelText(/^Email/), email);
  return dialog;
}

describe("the users section", () => {
  it("reads the people list for a colleague, never GET /users, and offers no control", async () => {
    const api = await open({ user: "NP" });
    expect(api.calls.some((call) => call.path === "/users")).toBe(false);
    expect(screen.queryAllByRole("button", { name: /^(Επεξεργασία|Πρόσκληση|Προσθήκη)/ })).toHaveLength(0);
    expect(screen.getByRole("heading", { name: "Εξωτερικοί συνεργάτες (χωρίς σύνδεση)" })).toBeInTheDocument();
  });

  it("shows each rate as euros, no rate as a dash with a spoken text, and the status as words", async () => {
    await open();
    expect(rowOf("Νίκος Παπαδάκης").textContent).toContain("110,00 €");
    expect(rowOf("Κατερίνα Μπέη").textContent).toContain("χωρίς αμοιβή");
    expect(rowOf("Νίκος Παπαδάκης").textContent).toContain("Ενεργός");
  });

  it("echoes the typed rate, says it applies from now on, and sends cents without touching other fields", async () => {
    const api = await open();
    const dialog = await openEdit("Νίκος Παπαδάκης");
    const rate = within(dialog).getByLabelText(/^Αμοιβή/);
    await userEvent.clear(rate);
    await userEvent.type(rate, "1.500");
    const described = (rate.getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent ?? "")
      .join(" ");
    expect(described).toContain("Διαβάζεται ως 1.500,00 €");
    expect(described).toContain("από εδώ και πέρα");
    await userEvent.click(within(dialog).getByRole("button", { name: /^Αποθήκευση/ }));
    await waitFor(() => expect(api.count("PATCH", /^\/users\//)).toBe(1));
    expect(api.bodies("PATCH", /^\/users\//)[0]).toEqual({ defaultRateCents: 150_000 });
  });

  it("keeps a wrong rate in the field with a Greek error and sends nothing", async () => {
    const api = await open();
    const dialog = await openEdit("Νίκος Παπαδάκης");
    const rate = within(dialog).getByLabelText(/^Αμοιβή/);
    await userEvent.clear(rate);
    await userEvent.type(rate, "12,345");
    await userEvent.click(within(dialog).getByRole("button", { name: /^Αποθήκευση/ }));
    await waitFor(() => expect(rate).toHaveAttribute("aria-invalid", "true"));
    expect(rate).toHaveValue("12,345");
    expect(api.count("PATCH", /^\/users\//)).toBe(0);
  });

  it("does not offer to demote or deactivate the only administrator and says why", async () => {
    await open();
    const dialog = await openEdit("Μαρία Θεοδωρίδου");
    expect(within(dialog).queryByRole("button", { name: /^(Αφαίρεση|Απενεργοποίηση)/ })).toBeNull();
    expect(
      within(dialog).getByText(/ένας ενεργός διαχειριστής|έναν ενεργό διαχειριστή|πρέπει να έχει πάντα έναν/),
    ).toBeInTheDocument();
  });

  it("asks before deactivating, names what happens, and explains a last-admin refusal in place", async () => {
    const api = await open();
    server.use(http.patch(`${API}/users/:personId`, () => problem(409, PROBLEM_CODES.peopleLastAdmin)));
    const dialog = await openEdit("Νίκος Παπαδάκης");
    await userEvent.click(within(dialog).getByRole("button", { name: /^Απενεργοποίηση λογαριασμού/ }));
    const confirm = await screen.findByRole("dialog");
    expect(confirm.textContent).toMatch(/συνδέσεις του τερματίζονται/);
    expect(confirm.textContent).toMatch(/δεν επανέρχεται/);
    expect(confirm.textContent).toMatch(/πρόσκληση|επαναφοράς κωδικού/);
    await userEvent.click(within(confirm).getByRole("button", { name: /^Απενεργοποίηση$/ }));
    expect(await within(confirm).findByRole("alert")).toHaveTextContent(/ενεργό διαχειριστή/);
    expect(api.recorded.filter((r) => r.method === "PATCH")).toHaveLength(0);
    expect(rowOf("Νίκος Παπαδάκης").textContent).toContain("Ενεργός");
  });

  it("lets an administrator demote herself when a second one exists, and the controls go after the role is read again", async () => {
    const api = await open();
    const promote = await openEdit("Νίκος Παπαδάκης");
    await userEvent.click(within(promote).getByRole("button", { name: /^Ορισμός ως διαχειριστή/ }));
    await userEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: /^Ορισμός ως διαχειριστή/ }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const self = await openEdit("Μαρία Θεοδωρίδου");
    await userEvent.click(within(self).getByRole("button", { name: /^Αφαίρεση δικαιωμάτων διαχειριστή/ }));
    const confirm = await screen.findByRole("dialog");
    expect(confirm.textContent).toMatch(/Αφορά εσάς/);
    // The role answer is slow: until it arrives the section must not show an error (GET /users would now answer 403).
    server.use(
      http.get(`${API}/me`, async () => {
        await delay(150);
        return HttpResponse.json(meResponse("MT"));
      }),
    );
    const alerts: string[] = [];
    const watch = new MutationObserver(() => {
      for (const alert of document.querySelectorAll('[role="alert"], .errstate')) alerts.push(alert.textContent ?? "");
    });
    watch.observe(document.body, { subtree: true, childList: true, characterData: true });
    await userEvent.click(within(confirm).getByRole("button", { name: /^Αφαίρεση δικαιωμάτων$/ }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Πρόσκληση χρήστη/ })).toBeNull());
    expect(await screen.findByText(/οι διαχειριστές του γραφείου/)).toBeInTheDocument();
    await screen.findAllByText("Νίκος Παπαδάκης");
    watch.disconnect();
    expect(alerts, "no error is shown during the switch").toEqual([]);
    expect(api.refused(), "GET /users is not asked again once she is no longer an administrator").toBe(0);
    expect(api.bodies("PATCH", /^\/users\//)).toEqual([{ isAdmin: true }, { isAdmin: false }]);
  });

  it("says plainly that no e-mail was sent when mail is off, names set-password, and offers no resend", async () => {
    await open({ mailEnabled: false });
    server.use(
      http.post(`${API}/users`, () =>
        HttpResponse.json(
          { user: invitedUser("Γιώργος Νέος", "g.neos@theodoridou-law.example"), inviteSent: false },
          { status: 201 },
        ),
      ),
    );
    const dialog = await fillInvite();
    await userEvent.click(within(dialog).getByRole("button", { name: /^Δημιουργία λογαριασμού/ }));
    const result = await screen.findByRole("dialog", { name: /δημιουργήθηκε/ });
    expect(result.textContent).toMatch(/δεν στάλθηκε email/);
    expect(result.textContent).toContain("set-password.js 'g.neos@theodoridou-law.example'");
    expect(within(result).queryByRole("button", { name: /^Επαναποστολή/ })).toBeNull();
  });

  it("offers a resend when mail is on but the invitation was not sent, and a failed resend can be repeated", async () => {
    await open();
    let resends = 0;
    server.use(
      http.post(`${API}/users`, () =>
        HttpResponse.json(
          { user: invitedUser("Γιώργος Νέος", "g.neos@theodoridou-law.example"), inviteSent: false },
          { status: 201 },
        ),
      ),
      http.post(`${API}/users/:personId/resend-invite`, () => {
        resends += 1;
        return resends === 1 ? problem(500, PROBLEM_CODES.internal) : new HttpResponse(null, { status: 204 });
      }),
    );
    const dialog = await fillInvite();
    await userEvent.click(within(dialog).getByRole("button", { name: /^Αποστολή πρόσκλησης/ }));
    const result = await screen.findByRole("dialog", { name: /δημιουργήθηκε/ });
    await userEvent.click(within(result).getByRole("button", { name: /^Επαναποστολή πρόσκλησης/ }));
    await userEvent.click(await within(result).findByRole("button", { name: /^Δοκιμάστε ξανά/ }));
    expect(await within(result).findByText(/στάλθηκε ξανά/)).toBeInTheDocument();
    expect(resends).toBe(2);
  });

  it("puts a duplicate e-mail on the e-mail field and keeps what was typed", async () => {
    await open();
    server.use(http.post(`${API}/users`, () => problem(409, PROBLEM_CODES.personDuplicateEmail)));
    const dialog = await fillInvite("Γιώργος Νέος", "n.papadakis@theodoridou-law.example");
    await userEvent.click(within(dialog).getByRole("button", { name: /^Αποστολή πρόσκλησης/ }));
    const email = within(dialog).getByLabelText(/^Email/);
    await waitFor(() => expect(email).toHaveAttribute("aria-invalid", "true"));
    expect(within(dialog).getByText(/χρησιμοποιείται ήδη/)).toBeInTheDocument();
    expect(email).toHaveValue("n.papadakis@theodoridou-law.example");
    expect(within(dialog).getByLabelText(/^Ονοματεπώνυμο/)).toHaveValue("Γιώργος Νέος");
  });

  it("sends one invitation for a double press while the first is pending", async () => {
    await open();
    let posts = 0;
    let release: () => void = () => undefined;
    server.use(
      http.post(`${API}/users`, async () => {
        posts += 1;
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return HttpResponse.json(
          { user: invitedUser("Γιώργος Νέος", "g.neos@theodoridou-law.example"), inviteSent: true },
          { status: 201 },
        );
      }),
    );
    const dialog = await fillInvite();
    const send = within(dialog).getByRole("button", { name: /^Αποστολή πρόσκλησης/ });
    await userEvent.click(send);
    await userEvent.click(send);
    await waitFor(() => expect(posts).toBe(1));
    release();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(posts).toBe(1);
  });

  it("never resends an invitation that got no answer: it reads the list and says the account exists", async () => {
    const api = await open();
    let posts = 0;
    server.use(
      http.post(`${API}/users`, () => {
        posts += 1;
        return HttpResponse.error();
      }),
    );
    const dialog = await fillInvite("Νίκος Παπαδάκης", "n.papadakis@theodoridou-law.example");
    const listReads = api.calls.filter((call) => call.path === "/users" && call.method === "GET").length;
    await userEvent.click(within(dialog).getByRole("button", { name: /^Αποστολή πρόσκλησης/ }));
    expect(await within(dialog).findByText(/ο λογαριασμός δημιουργήθηκε/)).toBeInTheDocument();
    expect(posts).toBe(1);
    expect(api.calls.filter((call) => call.path === "/users" && call.method === "GET").length).toBe(listReads + 1);
    expect(within(dialog).queryByRole("button", { name: /^Νέα αποστολή/ })).toBeNull();
  });

  it("blocks a flag change while the form holds unsaved edits and says to save or cancel first", async () => {
    await open();
    const dialog = await openEdit("Νίκος Παπαδάκης");
    expect(within(dialog).getByRole("button", { name: /^Απενεργοποίηση λογαριασμού/ })).toBeInTheDocument();
    const rate = within(dialog).getByLabelText(/^Αμοιβή/);
    await userEvent.clear(rate);
    await userEvent.type(rate, "130");
    expect(within(dialog).queryByRole("button", { name: /^(Απενεργοποίηση|Ορισμός)/ })).toBeNull();
    expect(within(dialog).getByText(/δεν αποθηκεύτηκαν/)).toBeInTheDocument();
  });

  it("returns from the confirmation to the user on Escape, with the dialog still open", async () => {
    await open();
    const dialog = await openEdit("Νίκος Παπαδάκης");
    await userEvent.click(within(dialog).getByRole("button", { name: /^Απενεργοποίηση λογαριασμού/ }));
    await screen.findByText(/συνδέσεις του τερματίζονται/);
    await userEvent.keyboard("{Escape}");
    expect(await screen.findByRole("dialog", { name: /^Χρήστης:/ })).toBeInTheDocument();
  });

  it("does not take an existing namesake for the associate an unanswered create may have added", async () => {
    await open();
    let posts = 0;
    server.use(
      http.post(`${API}/externals`, () => {
        posts += 1;
        return problem(503, PROBLEM_CODES.internal);
      }),
    );
    await userEvent.click(screen.getByRole("button", { name: /^Προσθήκη εξωτερικού συνεργάτη/ }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(/^Ονοματεπώνυμο/), "Σοφία Καραγιάννη");
    await userEvent.type(within(dialog).getByLabelText(/^Ιδιότητα/), "Δικαστική επιμελήτρια, Ιωάννινα");
    await userEvent.click(within(dialog).getByRole("button", { name: /^Προσθήκη συνεργάτη/ }));
    expect(await within(dialog).findByRole("button", { name: /^Νέα προσθήκη/ })).toBeInTheDocument();
    expect(within(dialog).queryByText(/πιθανότατα προστέθηκε/)).toBeNull();
    expect(posts).toBe(1);
  });

  it("offers an explicit second attempt for an associate only after the list shows it is absent", async () => {
    const api = await open();
    let posts = 0;
    server.use(
      http.post(`${API}/externals`, () => {
        posts += 1;
        return problem(503, PROBLEM_CODES.internal);
      }),
    );
    await userEvent.click(screen.getByRole("button", { name: /^Προσθήκη εξωτερικού συνεργάτη/ }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(/^Ονοματεπώνυμο/), "Νέα Συνεργάτιδα");
    await userEvent.click(within(dialog).getByRole("button", { name: /^Προσθήκη συνεργάτη/ }));
    const again = await within(dialog).findByRole("button", { name: /^Νέα προσθήκη/ });
    expect(posts).toBe(1);
    await userEvent.click(again);
    await waitFor(() => expect(posts).toBe(2));
    expect(api.count("POST", "/users")).toBe(0);
  });
});
