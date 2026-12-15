// Wave 2 acceptance, the screens of wave 1 as the amendment of 15 Dec 2026 changes them: the register in the order and
// wording of the API, the client card without calls to /today and /people, the step markers on Σήμερα, and the ready
// screen with the names the office already holds. Component level: each page is rendered by its route path inside the
// signed-in layout with the demo seed served by MSW; the answers that wave 2 changes come from the wave 2 fixture.
import { screen, waitFor } from "@testing-library/react";
import { http } from "msw";
import { describe, expect, it, vi } from "vitest";
import { server } from "../setup/server";
import { makeTestQueryClient } from "../setup/render";
import { ACTIONS, CATEGORIES, CLIENTS, MATTERS, TEMPLATES } from "../fixtures/demo-data";
import { API, ids, matterByCode, personName, problem } from "../fixtures/demo-api";
import { installDemoApiW2, registerInNewOrder, watchRequests } from "../fixtures/demo-api-w2";
import { before, main, matterCodes, norm, smallestElementWith, within } from "../fixtures/dom";
import { renderRouteW2 } from "../fixtures/route-w2";
import { cardOf, readable, rowOfStep, stepCheckbox, usePinnedBrowserClock } from "../fixtures/w2-dom";

vi.mock("next/navigation", async () => (await import("../fixtures/route")).navigationModule);

const answer500 = (path: string) => http.get(`${API}${path}`, () => problem(500, "internal"));
const title = (id: string): string => ACTIONS.find((a) => a.id === id)!.t;

describe("Φάκελοι register in the order and wording of the API", () => {
  usePinnedBrowserClock();

  it("AC-REG-7: the blocks come in the order of the API, the kicker and the lines use the API's date, kind and initials as plain text, and GET /today is never requested", async () => {
    installDemoApiW2();
    server.use(answer500("/today"));
    const watch = watchRequests();
    const rendered = await renderRouteW2("/register");
    expect(rendered.found, "a page exists at /register").toBe(true);
    await screen.findByText(/Φ-2026\/041/);
    const root = main();

    // The blocks in the order of `groups` (client names as headings).
    const names = registerInNewOrder().groups.map((group) => group.name);
    expect(names).toHaveLength(10);
    const headings = names.map((name) => screen.getByRole("heading", { name }));
    headings.slice(1).forEach((node, index) => expect(before(headings[index]!, node), `${names[index]} before ${names[index + 1]}`).toBe(true));

    // The kicker.
    expect(norm(root.textContent)).toContain("Δευτέρα 14 Δεκεμβρίου 2026");
    expect(norm(root.textContent)).toContain("6 βήματα σήμερα, 2 εκπρόθεσμα");

    // The line of Φ-2026/041.
    const otherCodes = MATTERS.filter((m) => m.code !== "Φ-2026/041").map((m) => m.code);
    const line = smallestElementWith(root, ["Φ-2026/041", "Τελευταίο", "Επόμενο"], otherCodes) as HTMLElement | null;
    expect(line, "line of Φ-2026/041").not.toBeNull();
    const text = norm(line?.textContent);
    expect(text).toMatch(/Τελευταίο\s*14\/12\s*·\s*Τηλεφωνική επικοινωνία\s*·\s*ΜΘ/);
    expect(text).toMatch(/Επόμενο\s*:?\s*εκπρόθεσμο από 11\/12/);
    const next = smallestElementWith(line as HTMLElement, ["Επόμενο", "εκπρόθεσμο από 11/12"], ["Τελευταίο"]);
    expect(norm(next?.textContent)).toMatch(/·\s*ΘΛ$/);

    // Initials are plain text with the full name as title; no chip, no image role.
    const initials = within(line as HTMLElement).getAllByTitle(personName("MT"));
    expect(initials.some((node) => norm(node.textContent) === "ΜΘ")).toBe(true);
    expect(within(line as HTMLElement).getAllByTitle(personName("TL")).some((node) => norm(node.textContent) === "ΘΛ")).toBe(true);
    expect(root.querySelector(".who, [role='img']"), "no initials chip on the register").toBeNull();
    expect(matterCodes(root)).toContain("Φ-2026/041");
    expect(watch.count("GET", "/today")).toBe(0);
  });
});

describe("the client card without the office-wide reads", () => {
  usePinnedBrowserClock();

  it("AC-CLIENT-6: the card of ΒΟΡΤΥΠ shows 041 before 057 with the lead's full name, '(βήμα 3 από 4)' only on the chain step, no notice, and never requests /today or /people", async () => {
    installDemoApiW2();
    server.use(answer500("/today"), answer500("/people"));
    const watch = watchRequests();
    const rendered = await renderRouteW2(`/clients/${ids.client("c1")}`);
    expect(rendered.found, "a page exists at /clients/<id>").toBe(true);
    await screen.findByRole("heading", { level: 1, name: CLIENTS[0]!.name });
    const root = main();
    await screen.findByText(/Φ-2026\/057/);

    const first = cardOf("Φ-2026/041", ["Φ-2026/057"]);
    const second = cardOf("Φ-2026/057", ["Φ-2026/041"]);
    expect(before(first, second)).toBe(true);
    for (const [card, code] of [[first, "Φ-2026/041"], [second, "Φ-2026/057"]] as const) {
      expect(readable(card), `lead of ${code}`).toContain(personName(matterByCode(code).lead));
    }

    const stepOf = (card: HTMLElement, id: string) => smallestElementWith(card, ["Επόμενο", title(id)]) as HTMLElement;
    expect(norm(stepOf(second, "a5").textContent)).toMatch(/\(βήμα 3 από 4\)$/);
    const unwordedStep = norm(stepOf(first, "a4").textContent);
    expect(unwordedStep).toContain("εκπρόθεσμο από 11/12/2026");
    expect(unwordedStep.slice(unwordedStep.indexOf(title("a4")) + title("a4").length)).not.toMatch(/βήμα/);

    expect(screen.queryByRole("alert")).toBeNull();
    expect(norm(root.textContent)).not.toMatch(/δεν είναι διαθέσιμ|μη διαθέσιμ|δεν φορτώθηκε/);
    expect(watch.count("GET", "/today")).toBe(0);
    expect(watch.count("GET", "/people")).toBe(0);
  });
});


describe("client-side navigation between wave 1 screens", () => {
  usePinnedBrowserClock();

  // forge: pin
  it("pin: going from the client card to a matter page and on to Φάκελοι with one shared cache shows every screen without an error", async () => {
    installDemoApiW2();
    const client = makeTestQueryClient();
    const matter = matterByCode("Φ-2026/033");
    const card = await renderRouteW2(`/clients/${ids.client("c2")}`, { client });
    expect(card.found, "a page exists at /clients/<id>").toBe(true);
    await screen.findByRole("heading", { level: 1, name: "Κωνσταντίνος Ραφαηλίδης" });
    await screen.findAllByText(/Φ-2026\/033/);
    (card as Extract<typeof card, { found: true }>).unmount();

    const page = await renderRouteW2(`/matters/${ids.matter(matter.id)}`, { client });
    await screen.findByRole("heading", { level: 1, name: matter.title });
    await screen.findByText("3 από 6 ολοκληρωμένα");
    expect(screen.queryByRole("alert")).toBeNull();
    (page as Extract<typeof page, { found: true }>).unmount();

    const register = await renderRouteW2("/register", { client });
    expect(register.found, "a page exists at /register").toBe(true);
    await screen.findByText(/Φ-2026\/041/);
    expect(matterCodes(main())).toContain("Φ-2026/033");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("step markers on Σήμερα", () => {
  usePinnedBrowserClock();

  it("AC-TODAY-8: chain rows read 'βήμα 4 από 6' and 'βήμα 3 από 4' and the standalone row has no 'βήμα' text", async () => {
    installDemoApiW2();
    const rendered = await renderRouteW2("/today");
    expect(rendered.found, "a page exists at /today").toBe(true);
    await screen.findByRole("heading", { name: /^Εκπρόθεσμα\s*\d+$/ });

    expect(readable(rowOfStep(stepCheckbox(title("a8"))))).toContain("βήμα 4 από 6");
    expect(readable(rowOfStep(stepCheckbox(title("a5"))))).toContain("βήμα 3 από 4");
    expect(readable(rowOfStep(stepCheckbox("Τελικό σχέδιο σύμβασης εκτελούντος — εργαστήριο αναλύσεων")))).not.toMatch(/βήμα/);
  });
});

describe("the ready screen", () => {
  usePinnedBrowserClock();

  it("AC-READY-2: NP's first sign-in lists the first 7 category names and 'και 6 ακόμη', the first 6 template names and 'και 3 ακόμη', and the 18 matters in 11 clients with 13 active and 5 archived", async () => {
    installDemoApiW2({ user: "NP", firstLogin: true });
    const rendered = await renderRouteW2("/ready");
    expect(rendered.found, "a page exists at /ready").toBe(true);
    await screen.findByRole("heading", { level: 1 });
    const root = main();
    await waitFor(() => expect(norm(root.textContent)).toMatch(/\b18\b/));
    const text = norm(root.textContent);

    const categories = CATEGORIES.map((c) => `§ ${c.name}`);
    categories.slice(0, 7).forEach((name) => expect(text, name).toContain(name));
    categories.slice(7).forEach((name) => expect(text, name).not.toContain(name));
    expect(categories[0]).toBe("§ Ενοχικό");
    expect(categories[6]).toBe("§ Προστασία δεδομένων");
    expect(text).toContain("και 6 ακόμη");

    TEMPLATES.slice(0, 6).forEach((t) => expect(text, t.name).toContain(t.name));
    TEMPLATES.slice(6).forEach((t) => expect(text, t.name).not.toContain(t.name));
    expect(text).toContain("και 3 ακόμη");

    const panel = smallestElementWith(root, ["18 φάκελοι σε 11 πελάτες", "13 ενεργοί", "5 αρχειοθετημένοι"]);
    expect(panel, "the matters panel holds the totals and both lines").not.toBeNull();
    await waitFor(() => expect(norm(panel?.textContent)).toMatch(/18 φάκελοι σε 11 πελάτες.*13 ενεργοί.*5 αρχειοθετημένοι/));
  });
});
