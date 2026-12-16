// Wave 4 acceptance, saving an entry with the Idempotency-Key. Component level: the matter page of Φ-2026/041 is rendered by
// its route path inside the signed-in layout with the demo seed and the wave 2 writes served by MSW; the keyed answers of
// the entry route, the dropped connection after a stored write, the failing timeline read and the refusal come from
// fixtures/demo-api-w4.ts. The tests read what the page sent (the header and the body of every request) and what the
// composer says and the API holds.
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ids, matterByCode } from "../fixtures/demo-api";
import { installDemoApiW2 } from "../fixtures/demo-api-w2";
import { KEY_FORMAT, installKeyedApi, keyText, type KeyedApiOptions } from "../fixtures/demo-api-w4";
import { norm } from "../fixtures/dom";
import { renderRouteW2 } from "../fixtures/route-w2";
import { toastText, usePinnedBrowserClock } from "../fixtures/w2-dom";

vi.mock("next/navigation", async () => (await import("../fixtures/route")).navigationModule);

const NOTE = "Τηλ. με τον πληρεξούσιο, ζητούν παράταση έως 20/12.";
const CHANGED_NOTE = `${NOTE} Επιβεβαίωση την Πέμπτη.`;

async function openMatterComposer(options: KeyedApiOptions) {
  const api = installDemoApiW2();
  const seen = installKeyedApi(options);
  const matter = matterByCode("Φ-2026/041");
  const rendered = await renderRouteW2(`/matters/${ids.matter(matter.id)}`);
  expect(rendered.found, "a page exists at /matters/<id>").toBe(true);
  await screen.findByRole("navigation", { name: "Κύρια πλοήγηση" });
  await screen.findByRole("heading", { level: 1, name: matter.title });
  await userEvent.click(await screen.findByRole("button", { name: /^Τι έγινε στον φάκελο;/ }));
  const note = await screen.findByRole("textbox", { name: "Κείμενο εγγραφής" });
  return { api, seen, note };
}

const saveButton = () => screen.getByRole("button", { name: "Καταχώριση στο χρονολόγιο" });
const entriesWith = (api: { created: { events: { note: string }[] } }, note: string): number =>
  api.created.events.filter((event) => event.note === note).length;

describe("saving an entry with the Idempotency-Key", () => {
  usePinnedBrowserClock();

  it("AC-TL-14: a save that the API stored and then dropped, with the timeline unreadable, is sent once more by 'Δεν υπάρχει — καταχώριση' with the same key and an equal body, and the API holds exactly 1 entry with that note", async () => {
    const { api, seen, note } = await openMatterComposer({ dropFirstEvent: true });
    await userEvent.type(note, NOTE);
    await userEvent.click(saveButton());

    await waitFor(() => expect(seen.eventCreate).toHaveLength(1));
    const first = seen.eventCreate[0]!;
    expect(keyText(first), "the first request carries an Idempotency-Key of 16 to 64 characters").toMatch(KEY_FORMAT);
    expect(first.outcome).toBe("dropped");

    await screen.findAllByText(/Το χρονολόγιο δεν φορτώθηκε, οπότε δεν έγινε έλεγχος\./);
    expect(seen.eventCreate, "nothing is sent again by itself").toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Δεν υπάρχει — καταχώριση" }));

    await waitFor(() => expect(seen.eventCreate).toHaveLength(2));
    const second = seen.eventCreate[1]!;
    expect(keyText(second), "the second request carries the key of the first").toBe(keyText(first));
    expect(second.body, "the two bodies are equal").toEqual(first.body);
    expect(second.outcome, "the API answered from the stored answer").toBe("replayed");

    await waitFor(() => expect(toastText()).toContain("Καταχωρίστηκε στο χρονολόγιο του Φ-2026/041"));
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Κείμενο εγγραφής" })).toBeNull());
    expect(entriesWith(api, NOTE), "the API holds exactly 1 entry with that note").toBe(1);
    expect(seen.eventCreate, "exactly 2 requests were sent").toHaveLength(2);
  });

  it("AC-TL-14: an entry refused with 400 and saved again with a changed note sends 2 different keys", async () => {
    const { api, seen, note } = await openMatterComposer({ refuseFirstEvent: true });
    await userEvent.type(note, NOTE);
    await userEvent.click(saveButton());

    await waitFor(() => expect(seen.eventCreate).toHaveLength(1));
    const first = seen.eventCreate[0]!;
    expect(keyText(first), "the first request carries an Idempotency-Key of 16 to 64 characters").toMatch(KEY_FORMAT);
    expect(first.outcome).toBe("refused");
    await screen.findAllByText(/Η εγγραφή δεν καταχωρίστηκε\./);
    expect(norm(document.body.textContent)).toContain("Το κείμενο και τα αρχεία σας παραμένουν εδώ");

    const field = screen.getByRole("textbox", { name: "Κείμενο εγγραφής" });
    await userEvent.type(field, " Επιβεβαίωση την Πέμπτη.");
    expect(field).toHaveValue(CHANGED_NOTE);
    await userEvent.click(saveButton());

    await waitFor(() => expect(seen.eventCreate).toHaveLength(2));
    const second = seen.eventCreate[1]!;
    expect(keyText(second), "the second request carries an Idempotency-Key of 16 to 64 characters").toMatch(KEY_FORMAT);
    expect(keyText(second), "a refused save and the save of a changed note do not share a key").not.toBe(keyText(first));
    expect(second.body).toMatchObject({ note: CHANGED_NOTE });
    expect(second.outcome).toBe("written");
    await waitFor(() => expect(entriesWith(api, CHANGED_NOTE)).toBe(1));
    expect(entriesWith(api, NOTE), "the refused note was never stored").toBe(0);
  });
});
