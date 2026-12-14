// Wave 1 acceptance, sign-in screen, recovery page and the demo-environment notice. Component level: the page is
// rendered by its route path with the Greek catalogue and a mocked API (MSW) that answers from the demo seed.
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { server } from "../setup/server";
import { errorTextOf, main } from "../fixtures/dom";
import { API, installDemoApi } from "../fixtures/demo-api";
import { renderRoute } from "../fixtures/route";

vi.mock("next/navigation", async () => (await import("../fixtures/route")).navigationModule);

const GREEK = /[Α-Ωα-ωΆ-Ώά-ώ]/;
const EMAIL = /^Email/;
const PASSWORD = /^Κωδικός/;

describe("sign-in screen", () => {
  it("AC-AUTH-15: submitting both fields empty sends no request, marks both fields invalid with a Greek error and focuses the email field", async () => {
    const api = installDemoApi({ user: null });
    const rendered = await renderRoute("/signin");
    expect(rendered.found, "a page exists at /signin").toBe(true);

    const submit = await screen.findByRole("button", { name: "Είσοδος" });
    const email = screen.getByLabelText(EMAIL);
    const password = screen.getByLabelText(PASSWORD);
    await userEvent.click(submit);

    expect(email).toHaveAttribute("aria-invalid", "true");
    expect(password).toHaveAttribute("aria-invalid", "true");
    expect(errorTextOf(email)).toMatch(GREEK);
    expect(errorTextOf(password)).toMatch(GREEK);
    expect(email).toHaveFocus();
    // Nothing that changes state was sent: no sign-in request left the page.
    expect(api.writes()).toEqual([]);
  });

  it("AC-AUTH-20: a wrong password shows the alert 'Λάθος email ή κωδικός.' and leaves the password field empty and focused", async () => {
    installDemoApi({ user: null });
    server.use(
      http.post(`${API}/auth/sign-in/email`, () =>
        HttpResponse.json({ code: "INVALID_EMAIL_OR_PASSWORD", message: "Invalid email or password" }, { status: 401 }),
      ),
    );
    const rendered = await renderRoute("/signin");
    expect(rendered.found, "a page exists at /signin").toBe(true);

    const email = await screen.findByLabelText(EMAIL);
    const password = screen.getByLabelText(PASSWORD);
    await userEvent.type(email, "maria@theodoridou-law.example");
    await userEvent.type(password, "not-the-real-password-test");
    await userEvent.click(screen.getByRole("button", { name: "Είσοδος" }));

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Λάθος email ή κωδικός."));
    expect(password).toHaveValue("");
    expect(password).toHaveFocus();
  });
});

describe("password recovery page", () => {
  it("AC-AUTH-18: with mail disabled the recovery page tells the visitor to contact the office administrator and offers no email form", async () => {
    const api = installDemoApi({ user: null, mailEnabled: false });

    // The visitor follows "Ξεχάσατε τον κωδικό;" from the sign-in page ...
    const signIn = await renderRoute("/signin");
    expect(signIn.found, "a page exists at /signin").toBe(true);
    const link = await screen.findByRole("link", { name: "Ξεχάσατε τον κωδικό;" });
    expect(link).toHaveAttribute("href", "/forgot-password");
    signIn.unmount();

    // ... and lands on the recovery page.
    const recovery = await renderRoute("/forgot-password");
    expect(recovery.found, "a page exists at /forgot-password").toBe(true);
    expect(
      await screen.findByText("Επικοινωνήστε με τη διαχειρίστρια του γραφείου για νέο κωδικό."),
    ).toBeInTheDocument();
    expect(api.answered("GET /config")).toBe(true);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByLabelText(EMAIL)).toBeNull();
    expect(screen.queryByRole("button", { name: /Αποστολή|Στείλτε/ })).toBeNull();
  });
});

describe("demo-environment notice", () => {
  it("AC-SEED-6: every signed-in page shows the demo notice when GET /config reports demoMode and none when it does not", async () => {
    const NOTICE = "Περιβάλλον επίδειξης: μην καταχωρίζετε πραγματικά στοιχεία πελατών.";
    const child = <p>Περιεχόμενο της σελίδας</p>;

    const withDemo = installDemoApi({ demoMode: true });
    const first = await renderRoute("/today", { child });
    expect(first.found).toBe(true);
    expect(await screen.findByText(NOTICE)).toBeInTheDocument();
    expect(withDemo.answered("GET /config")).toBe(true);
    first.unmount();

    const withoutDemo = installDemoApi({ demoMode: false });
    const second = await renderRoute("/today", { child });
    expect(second.found).toBe(true);
    await waitFor(() => expect(withoutDemo.answered("GET /config")).toBe(true));
    expect(await screen.findByText("Περιεχόμενο της σελίδας")).toBeInTheDocument();
    await act(async () => {
      await Promise.resolve();
    });
    expect(main()).toBeInTheDocument();
    expect(screen.queryByText(NOTICE)).toBeNull();
  });
});
