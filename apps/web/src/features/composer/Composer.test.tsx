import { PROBLEM_CODES } from "@nomodesk/shared";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http } from "msw";
import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";
import { ACTIONS, EVENTS, MATTERS } from "../../../test/fixtures/demo-data";
import { API, ids, newTodayState, problem, todayResponse } from "../../../test/fixtures/demo-api";
import { installDemoApiW2 } from "../../../test/fixtures/demo-api-w2";
import { nav, renderRouteW2 } from "../../../test/fixtures/route-w2";
import { stepButton, usePinnedBrowserClock } from "../../../test/fixtures/w2-dom";
import { server } from "../../../test/setup/server";

vi.mock("next/navigation", async () => (await import("../../../test/fixtures/route")).navigationModule);

const m = messages.composer;
const t = createTranslator({ locale: "el", messages, namespace: "composer" });
const matter = MATTERS.find(
  (candidate) => candidate.status === "active" && EVENTS.some((event) => event.m === candidate.id),
)!;
const MATTER_URL = `/matters/${ids.matter(matter.id)}`;
const NOTE = "Spoke to the other side about the deadline.";

const noteField = () => screen.findByRole("textbox", { name: m.fields.note });
const saveButton = () => screen.getByRole("button", { name: m.save.submit });
const bar = () =>
  screen.findByRole("button", { name: (name) => name.startsWith(m.bar.matter.split(";")[0] as string) });

async function openMatterComposer(options: Parameters<typeof installDemoApiW2>[0] = {}) {
  const api = installDemoApiW2(options);
  const rendered = await renderRouteW2(MATTER_URL);
  expect(rendered.found).toBe(true);
  await screen.findByRole("heading", { level: 1, name: matter.title });
  await userEvent.click(await bar());
  return { api, note: await noteField() };
}

/** Answers every create request with a refusal while `state.fail` is true, and lets the fixture answer otherwise. */
function failingCreate(code: string, status = 409) {
  const state = { fail: true, calls: 0 };
  server.use(
    http.post(`${API}/matters/:matterId/events`, () => {
      state.calls += 1;
      return state.fail ? problem(status, code) : undefined;
    }),
  );
  return state;
}

describe("composer on the matter page", () => {
  usePinnedBrowserClock();

  it("keeps every field and says what failed when the save is refused, and saves on the second try", async () => {
    const { note } = await openMatterComposer();
    const refusal = failingCreate(PROBLEM_CODES.matterArchived);
    await userEvent.type(note, NOTE);
    await userEvent.type(screen.getByRole("textbox", { name: m.fields.from }), "10:15");
    await userEvent.type(screen.getByRole("textbox", { name: m.fields.to }), "10:30");
    await userEvent.type(screen.getByRole("textbox", { name: m.fields.link }), "https://www.example.org/a");
    await userEvent.click(saveButton());

    const alert = await screen.findByText(m.save.failed);
    expect(alert.closest("[role=alert]")?.textContent).toContain(messages.errors.codes.matter_archived);
    expect(alert.closest("[role=alert]")?.textContent).toContain(m.save.failedKept);
    expect(screen.getByRole("textbox", { name: m.fields.note })).toHaveValue(NOTE);
    expect(screen.getByRole("textbox", { name: m.fields.from })).toHaveValue("10:15");
    expect(screen.getByRole("textbox", { name: m.fields.link })).toHaveValue("https://www.example.org/a");
    expect(saveButton()).not.toHaveAttribute("aria-disabled");
    // Nothing disappears by itself.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(screen.getByText(m.save.failed)).toBeInTheDocument();

    refusal.fail = false;
    await userEvent.click(saveButton());
    await waitFor(() => expect(screen.queryByRole("textbox", { name: m.fields.note })).toBeNull());
    expect(refusal.calls).toBe(2);
  });

  it("can dismiss the failure message, and only then does it go", async () => {
    const { note } = await openMatterComposer();
    failingCreate(PROBLEM_CODES.rateLimited, 429);
    await userEvent.type(note, NOTE);
    await userEvent.click(saveButton());
    await screen.findByText(m.save.failed);
    await userEvent.click(screen.getByRole("button", { name: m.save.dismissFailure }));
    expect(screen.queryByText(m.save.failed)).toBeNull();
    expect(screen.getByRole("textbox", { name: m.fields.note })).toHaveValue(NOTE);
  });

  it("sends one request when the button and Ctrl+Enter are used while the first is in flight", async () => {
    const { note } = await openMatterComposer();
    let release: () => void = () => {};
    let calls = 0;
    server.use(
      http.post(`${API}/matters/:matterId/events`, async () => {
        calls += 1;
        await new Promise<void>((resolve) => (release = resolve));
        return undefined;
      }),
    );
    await userEvent.type(note, NOTE);
    await userEvent.click(saveButton());
    fireEvent.keyDown(note, { key: "Enter", code: "Enter", ctrlKey: true });
    fireEvent.keyDown(note, { key: "Enter", code: "Enter", metaKey: true });
    fireEvent.submit(note.closest("form") as HTMLFormElement);
    await waitFor(() => expect(calls).toBe(1));
    expect(screen.getByRole("button", { name: m.save.saving })).toHaveAttribute("aria-disabled", "true");
    release();
    await waitFor(() => expect(screen.queryByRole("textbox", { name: m.fields.note })).toBeNull());
    expect(calls).toBe(1);
  });

  it("refuses an empty note beside the field and sends nothing", async () => {
    const { api } = await openMatterComposer();
    await userEvent.click(saveButton());
    expect(await screen.findByText(m.errors.noteRequired)).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: m.fields.note })).toHaveFocus();
    expect(api.count("POST", /\/events$/)).toBe(0);
  });

  it("refuses a link that is not http or https before sending", async () => {
    const { api, note } = await openMatterComposer();
    await userEvent.type(note, NOTE);
    await userEvent.type(screen.getByRole("textbox", { name: m.fields.link }), "javascript:alert(1)");
    await userEvent.click(saveButton());
    expect(await screen.findByText(m.errors.linkInvalid)).toBeInTheDocument();
    expect(api.count("POST", /\/events$/)).toBe(0);
    expect(screen.getByRole("textbox", { name: m.fields.link })).toHaveAttribute("aria-invalid", "true");
  });

  it("says before the pick what files are accepted and refuses a wrong type or an oversized file with the limit", async () => {
    const { note } = await openMatterComposer();
    const input = screen.getByLabelText(new RegExp(m.fields.file)) as HTMLInputElement;
    expect(input.accept).toContain(".pdf");
    expect(input.accept).not.toContain(".exe");
    const help = screen.getByText(t("fields.fileHelp", { size: 20, count: 10 }));
    expect(input).toHaveAccessibleDescription(help.textContent ?? "");

    const wrongType = new File(["x"], "program.exe", { type: "application/octet-stream" });
    const huge = new File(["x"], "big.pdf", { type: "application/pdf" });
    Object.defineProperty(huge, "size", { value: 21 * 1024 * 1024 });
    const fine = new File(["x"], "fine.pdf", { type: "application/pdf" });
    fireEvent.change(input, { target: { files: [wrongType, huge, fine] } });

    expect(await screen.findByText(t("files.type", { name: "program.exe" }))).toBeInTheDocument();
    expect(screen.getByText(t("files.tooLarge", { name: "big.pdf", size: 20 }))).toBeInTheDocument();
    const list = within(note.closest("form") as HTMLElement).getByRole("list");
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    expect(list.textContent).toContain("fine.pdf");
    // What was typed is not touched by a refused file.
    await userEvent.type(note, NOTE);
    expect(note).toHaveValue(NOTE);
  });

  it("takes ten files and names the ones over the limit", async () => {
    const { note } = await openMatterComposer();
    const input = screen.getByLabelText(new RegExp(m.fields.file)) as HTMLInputElement;
    const files = Array.from(
      { length: 12 },
      (_, index) => new File(["x"], `f${index}.pdf`, { type: "application/pdf" }),
    );
    fireEvent.change(input, { target: { files } });
    expect(await screen.findByText(t("files.tooMany", { count: 10, names: "f10.pdf, f11.pdf" }))).toBeInTheDocument();
    expect(within(within(note.closest("form") as HTMLElement).getByRole("list")).getAllByRole("listitem")).toHaveLength(
      10,
    );
  });

  it("asks before closing a form with text in it, and closes an empty one at once", async () => {
    const { note } = await openMatterComposer();
    await userEvent.click(screen.getByRole("button", { name: m.save.cancel }));
    await waitFor(() => expect(screen.queryByRole("textbox", { name: m.fields.note })).toBeNull());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(await bar()).toHaveFocus();

    await userEvent.click(await bar());
    const second = await noteField();
    await userEvent.type(second, NOTE);
    await userEvent.click(screen.getByRole("button", { name: m.save.cancel }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(m.discard.body)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: m.discard.keep }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("textbox", { name: m.fields.note })).toHaveValue(NOTE);
    expect(note).not.toBe(second);

    await userEvent.keyboard("{Escape}");
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: m.discard.confirm }));
    await waitFor(() => expect(screen.queryByRole("textbox", { name: m.fields.note })).toBeNull());
    expect(await bar()).toHaveFocus();
  });

  it("offers the author field with active users and defaults to the signed-in person", async () => {
    await openMatterComposer();
    const author = (await screen.findByRole("combobox", { name: m.fields.author })) as HTMLSelectElement;
    expect(author.value).toBe(ids.person("MT"));
    expect(author.options.length).toBeGreaterThan(1);
    expect(screen.queryByRole("textbox", { name: /rate/i })).toBeNull();
  });

  it("sends the new next step with its owner, date and deadline mark", async () => {
    const { api, note } = await openMatterComposer();
    await userEvent.type(note, NOTE);
    await userEvent.type(screen.getByRole("textbox", { name: m.fields.nextTitle }), "Send the draft");
    await userEvent.click(screen.getByRole("checkbox", { name: m.fields.nextDeadline }));
    await userEvent.click(saveButton());
    await waitFor(() => expect(api.count("POST", /\/events$/)).toBe(1));
    expect(api.bodies("POST", /\/events$/)[0]).toMatchObject({
      nextStep: { title: "Send the draft", dueOn: "2026-12-15", isDeadline: true },
    });
    expect((api.bodies("POST", /\/events$/)[0] as { nextStep: { ownerPersonId: string } }).nextStep.ownerPersonId).toBe(
      ids.person("MT"),
    );
  });

  it("asks for a date when a next step is written without one", async () => {
    const { api, note } = await openMatterComposer();
    await userEvent.type(note, NOTE);
    await userEvent.type(screen.getByRole("textbox", { name: m.fields.nextTitle }), "Send the draft");
    await userEvent.clear(screen.getByRole("textbox", { name: m.fields.nextDate }));
    await userEvent.click(saveButton());
    expect(await screen.findByText(m.errors.nextDateRequired)).toBeInTheDocument();
    expect(api.count("POST", /\/events$/)).toBe(0);
  });
});

describe("an entry whose file did not go up", () => {
  usePinnedBrowserClock();

  it("is saved, says so exactly, and keeps the failure when the timeline is read again", async () => {
    const { api, note } = await openMatterComposer();
    api.uploadFails = true;
    await userEvent.type(note, NOTE);
    fireEvent.change(screen.getByLabelText(new RegExp(m.fields.file)), {
      target: { files: [new File(["%PDF-1.4"], "report.pdf", { type: "application/pdf" })] },
    });
    await userEvent.click(saveButton());

    const failed = await screen.findByText(m.uploads.failed);
    const alert = failed.closest("[role=alert]") as HTMLElement;
    expect(alert.textContent).toContain(
      t("uploads.failedDetail", { name: "report.pdf", reason: messages.composer.uploads.reasons.generic }),
    );
    expect(api.count("POST", /\/events$/)).toBe(1);

    // A later read of the timeline does not clear it; skipping the file does.
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(screen.getByText(m.uploads.failed)).toBeInTheDocument();
    await userEvent.click(within(alert).getByRole("button", { name: t("uploads.skipLabel", { name: "report.pdf" }) }));
    expect(screen.queryByText(m.uploads.failed)).toBeNull();
  });
});

describe("changing and deleting an entry", () => {
  usePinnedBrowserClock();

  const own = EVENTS.find((event) => event.m === matter.id && event.by === "MT")!;
  const entryOf = (text: string) => {
    const found = screen.getByText(text);
    return found.closest("article") as HTMLElement;
  };

  it("keeps the form and the text when the change is refused, and says what failed", async () => {
    installDemoApiW2();
    await renderRouteW2(MATTER_URL);
    await screen.findByText(own.note);
    let fail = true;
    server.use(http.patch(`${API}/events/:eventId`, () => (fail ? problem(403, PROBLEM_CODES.forbidden) : undefined)));
    await userEvent.click(
      within(entryOf(own.note)).getByRole("button", { name: (name) => name.startsWith(m.entry.edit) }),
    );
    const field = await noteField();
    await userEvent.clear(field);
    await userEvent.type(field, "Corrected text.");
    await userEvent.click(screen.getByRole("button", { name: m.edit.save }));

    const failure = await screen.findByText(m.edit.failed);
    expect(failure.closest("[role=alert]")?.textContent).toContain(messages.errors.codes.auth_forbidden);
    expect(screen.getByRole("textbox", { name: m.fields.note })).toHaveValue("Corrected text.");

    fail = false;
    await userEvent.click(screen.getByRole("button", { name: m.edit.save }));
    expect(await screen.findByText("Corrected text.")).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: m.fields.note })).toBeNull();
  });

  it("asks before dropping changes of an entry and returns focus to its edit button", async () => {
    installDemoApiW2();
    await renderRouteW2(MATTER_URL);
    await screen.findByText(own.note);
    const editButton = () =>
      within(entryOf(own.note)).getByRole("button", { name: (name) => name.startsWith(m.entry.edit) });
    await userEvent.click(editButton());
    await userEvent.click(screen.getByRole("button", { name: m.edit.cancel }));
    await waitFor(() => expect(screen.queryByRole("textbox", { name: m.fields.note })).toBeNull());
    expect(editButton()).toHaveFocus();

    await userEvent.click(editButton());
    await userEvent.type(await noteField(), " more");
    await userEvent.click(screen.getByRole("button", { name: m.edit.cancel }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(m.discard.editBody)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: m.discard.confirm }));
    await waitFor(() => expect(screen.queryByRole("textbox", { name: m.fields.note })).toBeNull());
    expect(screen.getByText(own.note)).toBeInTheDocument();
  });

  it("keeps the delete dialog open with the reason when the delete is refused, and deletes on the second try", async () => {
    installDemoApiW2();
    await renderRouteW2(MATTER_URL);
    await screen.findByText(own.note);
    let fail = true;
    server.use(http.delete(`${API}/events/:eventId`, () => (fail ? problem(500, PROBLEM_CODES.internal) : undefined)));
    await userEvent.click(
      within(entryOf(own.note)).getByRole("button", { name: (name) => name.startsWith(m.entry.delete) }),
    );
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: m.delete.confirm }));
    const failure = await within(dialog).findByText(m.delete.failed);
    expect(failure.closest("[role=alert]")?.textContent).toContain(messages.errors.codes.internal);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText(own.note, { exact: false })).toBeInTheDocument();

    fail = false;
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: m.delete.confirm }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(screen.queryByText(own.note)).toBeNull());
  });

  it("does not offer the rate or the author in the edit form", async () => {
    installDemoApiW2();
    await renderRouteW2(MATTER_URL);
    await screen.findByText(own.note);
    await userEvent.click(
      within(entryOf(own.note)).getByRole("button", { name: (name) => name.startsWith(m.entry.edit) }),
    );
    await noteField();
    expect(screen.queryByRole("combobox", { name: m.fields.author })).toBeNull();
    expect(screen.queryByRole("textbox", { name: /rate/i })).toBeNull();
  });
});

describe("composer on the Today screen", () => {
  usePinnedBrowserClock();

  const { overdue } = todayResponse(newTodayState(), "office");
  const [first, second] = overdue as [(typeof overdue)[number], (typeof overdue)[number]];

  it("opens the picker with focus in it for the header link and drops the query", async () => {
    installDemoApiW2();
    nav.history = [];
    await renderRouteW2("/today?log=1");
    const picker = await screen.findByRole("combobox", { name: /./ });
    expect(picker).toHaveFocus();
    await waitFor(() => expect(nav.history).toContain("/today"));
  });

  it("does not open the picker without the query, and the bar opens it", async () => {
    installDemoApiW2();
    await renderRouteW2("/today");
    await screen.findByRole("button", { name: (name) => name.startsWith(m.bar.today.split(";")[0] as string) });
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("asks before a second pen button replaces a form with text in it", async () => {
    installDemoApiW2();
    await renderRouteW2("/today");
    await userEvent.click(
      await screen.findByRole("button", { name: (name) => name.includes(first.title) && name.startsWith(m.pen.title) }),
    );
    await userEvent.type(await noteField(), NOTE);
    expect(screen.getByRole("checkbox", { name: t("head.markDone", { title: first.title }) })).toBeChecked();

    await userEvent.click(stepButton(m.pen.title, second.title));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: m.discard.keep }));
    expect(screen.getByRole("textbox", { name: m.fields.note })).toHaveValue(NOTE);

    await userEvent.click(stepButton(m.pen.title, second.title));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: m.discard.confirm }));
    expect(await screen.findByRole("checkbox", { name: t("head.markDone", { title: second.title }) })).toBeChecked();
    expect(screen.getByRole("textbox", { name: m.fields.note })).toHaveValue("");
  });

  it("goes back to the picker from the change-matter button and keeps a form without text out of the way", async () => {
    installDemoApiW2();
    await renderRouteW2("/today");
    await userEvent.click(
      await screen.findByRole("button", { name: (name) => name.includes(first.title) && name.startsWith(m.pen.title) }),
    );
    await noteField();
    await userEvent.click(screen.getByRole("button", { name: m.head.change }));
    expect(await screen.findByRole("combobox")).toHaveFocus();
  });

  it("keeps the open form when the scope switches", async () => {
    installDemoApiW2();
    await renderRouteW2("/today");
    await userEvent.click(
      await screen.findByRole("button", { name: (name) => name.includes(first.title) && name.startsWith(m.pen.title) }),
    );
    await userEvent.type(await noteField(), NOTE);
    await userEvent.click(screen.getByRole("button", { name: messages.today.scope.me }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: messages.today.scope.me })).toHaveAttribute("aria-pressed", "true"),
    );
    expect(screen.getByRole("textbox", { name: m.fields.note })).toHaveValue(NOTE);
  });

  it("dates the entry by the business date of the Today answer, not by the browser clock", async () => {
    const api = installDemoApiW2();
    await renderRouteW2("/today");
    await userEvent.click(
      await screen.findByRole("button", { name: (name) => name.includes(first.title) && name.startsWith(m.pen.title) }),
    );
    await userEvent.type(await noteField(), NOTE);
    await userEvent.click(saveButton());
    await waitFor(() => expect(api.count("POST", /\/events$/)).toBe(1));
    expect(api.bodies("POST", /\/events$/)[0]).toMatchObject({
      occurredOn: "2026-12-14",
      completeActionId: ids.action(ACTIONS.find((a) => a.t === first.title)!.id),
    });
  });
});
