// Wave 1 acceptance, Φάκελοι register. Component level: /register is rendered by its route path inside the signed-in
// layout, with the demo seed (13 active matters under 10 clients, 5 archived, 9 categories in use) served by MSW.
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { CATEGORIES, CLIENTS, MATTERS } from "../fixtures/demo-data";
import { installDemoApi } from "../fixtures/demo-api";
import { isMarked, main, matterCodes, norm, smallestElementWith, within } from "../fixtures/dom";
import { renderRoute, type RouteRender } from "../fixtures/route";

vi.mock("next/navigation", async () => (await import("../fixtures/route")).navigationModule);

const active = MATTERS.filter((m) => m.status === "active");
const categoryName = (key: string) => CATEGORIES.find((c) => c.id === key)!.name;
const clientName = (key: string) => CLIENTS.find((c) => c.id === key)!.name;
const FIRST_CLIENT = clientName("c1");

async function openRegister() {
  const api = installDemoApi();
  const rendered = await renderRoute("/register");
  expect(rendered.found, "a page exists at /register").toBe(true);
  await screen.findByText(/Φ-2026\/041/);
  return { api, rendered: rendered as Extract<RouteRender, { found: true }> };
}

describe("Φάκελοι register", () => {
  it("AC-REG-1: groups the 13 active matters under 10 clients, each line shows code, category, Τελευταίο and Επόμενο, ΒΟΡΤΥΠ ends with '+ 2 αρχειοθετημένοι φάκελοι' and Τσολάκης is listed under 'Πελάτες χωρίς ενεργό φάκελο'", async () => {
    await openRegister();
    const root = main();

    // 13 active matters, no archived one.
    const codes = matterCodes(root);
    expect(new Set(codes)).toEqual(new Set(active.map((m) => m.code)));
    expect(codes).toHaveLength(13);

    // 10 clients with an active matter head a block; the client without one does not.
    const withActive = new Set(active.map((m) => m.client));
    for (const client of CLIENTS) {
      const found = screen.queryByRole("heading", { name: client.name });
      expect(found !== null, `block of ${client.short}`).toBe(withActive.has(client.id));
    }
    expect(withActive.size).toBe(10);

    // Every line carries the code, the category and the two sentences.
    for (const matter of active) {
      const others = active.filter((m) => m.id !== matter.id).map((m) => m.code);
      const line = smallestElementWith(root, [matter.code, categoryName(matter.cat), "Τελευταίο", "Επόμενο"], others);
      expect(line, `line of ${matter.code}`).not.toBeNull();
    }

    // The ΒΟΡΤΥΠ block ends with its archived count, after both active lines.
    const otherClients = CLIENTS.filter((c) => c.id !== "c1").map((c) => c.name);
    const block = smallestElementWith(root, [FIRST_CLIENT, "+ 2 αρχειοθετημένοι φάκελοι"], otherClients);
    expect(block, "the ΒΟΡΤΥΠ block").not.toBeNull();
    const text = norm(block?.textContent);
    expect(text.indexOf("+ 2 αρχειοθετημένοι φάκελοι")).toBeGreaterThan(text.lastIndexOf("Φ-2026/057"));

    // The closing line.
    const closing = smallestElementWith(root, ["Πελάτες χωρίς ενεργό φάκελο", "Ευστάθιος Τσολάκης"], [FIRST_CLIENT]);
    expect(closing, "the closing line").not.toBeNull();
  });

  it("AC-REG-2: 'Ανά κατηγορία' groups by the 9 legal categories in use, '§ Ενοχικό' holds 3 matters and each line also shows the client name", async () => {
    await openRegister();
    await userEvent.click(screen.getByRole("button", { name: "Ανά κατηγορία" }));

    await waitFor(() => expect(screen.getAllByRole("heading", { name: /^§/ })).toHaveLength(9));
    const group = await screen.findByRole("heading", { name: /^§\s*Ενοχικό$/ });
    expect(group).toBeInTheDocument();

    const inCategory = active.filter((m) => m.cat === "enoch");
    expect(inCategory).toHaveLength(3);
    const elsewhere = active.filter((m) => m.cat !== "enoch").map((m) => m.code);
    const container = smallestElementWith(
      main(),
      ["§ Ενοχικό", ...inCategory.map((m) => m.code)],
      elsewhere,
    );
    expect(container, "the § Ενοχικό group").not.toBeNull();
    expect(matterCodes(container as Element)).toHaveLength(3);
    for (const matter of inCategory) {
      const others = inCategory.filter((m) => m.id !== matter.id).map((m) => m.code);
      const line = smallestElementWith(container as Element, [matter.code, clientName(matter.client)], others);
      expect(line, `client name on the line of ${matter.code}`).not.toBeNull();
    }
  });

  it("AC-REG-3: choosing 'Κληρονομικό' from the index or from the select lists only Φ-2026/033 and marks the chosen control as selected", async () => {
    for (const control of ["index", "select"] as const) {
      const { rendered } = await openRegister();

      // The index shows every category with its count.
      expect(await screen.findByRole("button", { name: /^Όλοι οι φάκελοι\s*13$/ })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /^Ενοχικό\s*3$/ })).toBeInTheDocument();
      const inheritance = screen.getByRole("button", { name: /^Κληρονομικό\s*1$/ });

      if (control === "index") {
        await userEvent.click(inheritance);
      } else {
        const select = screen.getByRole("combobox", { name: /Κατηγορία/ });
        await userEvent.selectOptions(select, within(select).getByRole("option", { name: /Κληρονομικό/ }));
      }

      await waitFor(() => expect(matterCodes(main())).toEqual(["Φ-2026/033"]));
      if (control === "index") {
        expect(isMarked(screen.getByRole("button", { name: /^Κληρονομικό\s*1$/ })), "the index entry is marked").toBe(true);
        expect(isMarked(screen.getByRole("button", { name: /^Όλοι οι φάκελοι\s*13$/ }))).toBe(false);
      } else {
        const select = screen.getByRole("combobox", { name: /Κατηγορία/ });
        expect(within(select).getByRole("option", { name: /Κληρονομικό/ })).toHaveProperty("selected", true);
      }
      rendered.unmount();
    }
  });
});
