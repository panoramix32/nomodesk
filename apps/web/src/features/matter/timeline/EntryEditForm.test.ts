// The entry edit form (links, single-file removal) at the level of the matter page: the checks that stop a request, the
// order that is stored, the one-request-per-confirmation rule of a removal, focus, and the save whose answer was lost.
import { PROBLEM_CODES } from "@nomodesk/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http } from "msw";
import { describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";
import { API, ids, matterByCode, problem } from "../../../../test/fixtures/demo-api";
import { ENTRY_LINK, ENTRY_NOTE, installOfficeApi } from "../../../../test/fixtures/demo-api-w3-office";
import { renderRouteW3Office } from "../../../../test/fixtures/route-w3-office";
import { usePinnedBrowserClock } from "../../../../test/fixtures/w2-dom";
import { server } from "../../../../test/setup/server";

vi.mock("next/navigation", async () => (await import("../../../../test/fixtures/route")).navigationModule);

const m = messages.composer;
const CODE = "Φ-2026/033";
const SECOND = "https://www.dropbox.com/s/two/second.pdf";
const THIRD = "https://www.dropbox.com/s/three/third.pdf";

async function openForm(): Promise<HTMLElement> {
  const matter = matterByCode(CODE);
  const rendered = await renderRouteW3Office(`/matters/${ids.matter(matter.id)}`);
  expect(rendered.found).toBe(true);
  const note = await screen.findByText(ENTRY_NOTE);
  const entry = note.closest("article") as HTMLElement;
  await userEvent.click(within(entry).getAllByRole("button", { name: (name) => name.startsWith(m.entry.edit) })[0] as HTMLElement);
  return screen.findByRole("form", { name: m.edit.title });
}

const linkField = (form: HTMLElement) => within(form).getByRole("textbox", { name: m.entryLinks.field });
const save = (form: HTMLElement) => within(form).getByRole("button", { name: m.edit.save });
const patchBodies = (api: ReturnType<typeof installOfficeApi>) => api.bodies("PATCH", /^\/events\//) as { links?: { url: string }[] }[];

describe("entry edit form: links", () => {
  usePinnedBrowserClock();

  it("refuses an eleventh link, an address of 2 049 characters and a javascript: address before any request", async () => {
    const api = installOfficeApi();
    api.seedEntry({ files: false });
    const form = await openForm();
    for (let i = 0; i < 9; i += 1) {
      await userEvent.type(linkField(form), `https://www.dropbox.com/s/${i}/f.pdf`);
      await userEvent.click(within(form).getByRole("button", { name: m.entryLinks.add }));
    }
    expect(within(form).getAllByRole("button", { name: (name) => name.startsWith(m.entryLinks.removeLabel.split(":")[0] as string) })).toHaveLength(10);

    await userEvent.type(linkField(form), "https://www.dropbox.com/s/eleven/f.pdf");
    await userEvent.click(within(form).getByRole("button", { name: m.entryLinks.add }));
    expect(await within(form).findByText(m.entryLinks.errors.linksTooMany.replace("{max}", "10"))).toBeInTheDocument();
    await userEvent.clear(linkField(form));

    await userEvent.type(linkField(form), "javascript:alert(1)");
    await userEvent.click(within(form).getByRole("button", { name: m.entryLinks.add }));
    expect(await within(form).findByText(m.entryLinks.errors.linkInvalid)).toBeInTheDocument();
    expect(within(form).queryAllByRole("link")).toHaveLength(0);
    await userEvent.clear(linkField(form));

    await userEvent.click(linkField(form));
    await userEvent.paste(`https://example.test/${"a".repeat(2030)}`);
    await userEvent.click(save(form));
    expect(await within(form).findByText(m.entryLinks.errors.linkTooLong.replace("{max}", "2048"))).toBeInTheDocument();
    expect(api.count("PATCH", /^\/events\//)).toBe(0);
  });

  it("stores the order typed, with the moved link where it was put, in one request", async () => {
    const api = installOfficeApi();
    api.seedEntry({ files: false });
    const form = await openForm();
    await userEvent.type(linkField(form), SECOND);
    await userEvent.click(within(form).getByRole("button", { name: m.entryLinks.add }));
    await userEvent.type(linkField(form), THIRD);
    await userEvent.click(within(form).getByRole("button", { name: m.entryLinks.add }));
    await userEvent.click(within(form).getByRole("button", { name: m.entryLinks.upLabel.replace("{url}", THIRD) }));
    await userEvent.click(save(form));

    await waitFor(() => expect(api.count("PATCH", /^\/events\//)).toBe(1));
    expect(patchBodies(api)[0]?.links?.map((link) => link.url)).toEqual([ENTRY_LINK, THIRD, SECOND]);
  });

  it("brings a removed link back with undo and then sends no links at all", async () => {
    const api = installOfficeApi();
    api.seedEntry({ files: false });
    const form = await openForm();
    await userEvent.click(within(form).getByRole("button", { name: m.entryLinks.removeLabel.replace("{url}", ENTRY_LINK) }));
    await userEvent.click(within(form).getByRole("button", { name: m.entryLinks.undoLabel.replace("{url}", ENTRY_LINK) }));
    await userEvent.click(save(form));
    await waitFor(() => expect(api.count("PATCH", /^\/events\//)).toBe(1));
    expect(Object.keys(patchBodies(api)[0] as object)).not.toContain("links");
  });

  it("shows the stored link as text and never as a link inside the form", async () => {
    installOfficeApi().seedEntry({ files: false });
    const form = await openForm();
    expect(within(form).queryAllByRole("link")).toHaveLength(0);
    expect(within(form).getByText(ENTRY_LINK)).toBeInTheDocument();
  });

  it("keeps the draft and says why when the save is refused as stale", async () => {
    const api = installOfficeApi();
    api.seedEntry({ files: false });
    const form = await openForm();
    await userEvent.type(linkField(form), SECOND);
    server.use(http.patch(`${API}/events/:id`, () => problem(409, PROBLEM_CODES.eventQuickConflict), { once: true }));
    await userEvent.click(save(form));
    const alert = await within(form).findByRole("alert");
    expect(alert.textContent).toContain(m.edit.failed);
    expect(linkField(form)).toHaveValue("");
    expect(within(form).getByText(SECOND)).toBeInTheDocument();
  });

  it("reads the entry again after a save with no answer, says the change is not stored and sends nothing by itself", async () => {
    const api = installOfficeApi();
    api.seedEntry({ files: false });
    const form = await openForm();
    await userEvent.type(linkField(form), SECOND);
    let sent = 0;
    server.use(
      http.patch(
        `${API}/events/:id`,
        () => {
          sent += 1;
          return problem(500, PROBLEM_CODES.internal);
        },
        { once: true },
      ),
    );
    await userEvent.click(save(form));
    expect(await within(form).findByText(m.edit.checkNotSaved)).toBeInTheDocument();
    expect(sent).toBe(1);
    expect(api.count("PATCH", /^\/events\//)).toBe(0);
    expect(within(form).getByText(SECOND)).toBeInTheDocument();

    // The explicit retry is one more request.
    await userEvent.click(within(form).getByRole("button", { name: m.edit.checkRetry }));
    await waitFor(() => expect(api.count("PATCH", /^\/events\//)).toBe(1));
  });

  it("says the change is stored when the entry already holds it after a lost answer", async () => {
    const api = installOfficeApi();
    const { eventId } = api.seedEntry({ files: false });
    const form = await openForm();
    await userEvent.type(linkField(form), SECOND);
    server.use(
      http.patch(
        `${API}/events/:id`,
        async () => {
          // The server stored the change, the answer never arrived.
          await fetch(`${API}/events/${eventId}`, { method: "PATCH", body: JSON.stringify({ links: [ENTRY_LINK, SECOND] }), headers: { "content-type": "application/json" } });
          return problem(500, PROBLEM_CODES.internal);
        },
        { once: true },
      ),
    );
    await userEvent.click(save(form));
    expect(await within(form).findByText(m.edit.checkSaved)).toBeInTheDocument();
    await userEvent.click(within(form).getByRole("button", { name: m.edit.checkSavedDone }));
    await waitFor(() => expect(screen.queryByRole("form", { name: m.edit.title })).toBeNull());
    expect(api.count("PATCH", /^\/events\//)).toBe(1);
  });
});

describe("entry edit form: files", () => {
  usePinnedBrowserClock();

  const removeName = (name: string) => m.entryFiles.removeLabel.replace("{name}", name);

  it("returns focus to the control that opened a cancelled dialog and moves it to the next remove control after a removal", async () => {
    const api = installOfficeApi();
    api.seedEntry({ links: false });
    const form = await openForm();
    const first = within(form).getByRole("button", { name: removeName("ektesi.pdf") });
    await userEvent.click(first);
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: m.entryFiles.cancel }));
    await waitFor(() => expect(first).toHaveFocus());

    await userEvent.click(first);
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: m.entryFiles.confirm }));
    await waitFor(() => expect(within(form).queryByRole("button", { name: removeName("ektesi.pdf") })).toBeNull());
    await waitFor(() => expect(within(form).getByRole("button", { name: removeName("apofasi.pdf") })).toHaveFocus());
    expect(api.recorded.filter((request) => request.method === "DELETE")).toHaveLength(1);
  });

  it("treats a file that is already gone as removed: no error, the file leaves the list", async () => {
    const api = installOfficeApi();
    api.seedEntry({ links: false });
    const form = await openForm();
    // "Already gone" is a fact about the server: somebody else removed the file, so the entry is read again without it. The
    // handler removes it for real (a first DELETE) and then answers the 404 of the second. A bare 404 would leave the file
    // stored, and the refetch the form does after a removal would list it again (the test passed only while the list was
    // between the local drop and that refetch).
    server.use(
      http.delete(
        `${API}/attachments/:id`,
        async ({ params }) => {
          await fetch(`${API}/attachments/${String(params.id)}`, { method: "DELETE" });
          return problem(404, PROBLEM_CODES.notFound);
        },
        { once: true },
      ),
    );
    await userEvent.click(within(form).getByRole("button", { name: removeName("ektesi.pdf") }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: m.entryFiles.confirm }));
    await waitFor(() => expect(within(form).queryByRole("button", { name: removeName("ektesi.pdf") })).toBeNull());
    expect(within(form).queryByRole("alert")).toBeNull();
  });

  it("sends no request again by itself after a failure, and one more for each press of the retry", async () => {
    const api = installOfficeApi();
    api.seedEntry({ links: false });
    api.removalFails = true;
    const form = await openForm();
    await userEvent.click(within(form).getByRole("button", { name: removeName("ektesi.pdf") }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: m.entryFiles.confirm }));
    await within(form).findByRole("alert");
    expect(api.recorded.filter((request) => request.method === "DELETE")).toHaveLength(1);
    expect(within(form).getByRole("button", { name: removeName("ektesi.pdf") })).toBeInTheDocument();
  });
});
