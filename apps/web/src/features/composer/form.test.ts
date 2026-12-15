import { describe, expect, it } from "vitest";
import {
  buildCreateRequest,
  buildUpdateRequest,
  checkEntry,
  checkNextStep,
  formatFileSize,
  hasContent,
  isHttpLink,
  parseTimeInput,
  refuseFile,
  type EntryDraft,
  type NextStepDraft,
} from "./form";

const draft = (change: Partial<EntryDraft> = {}): EntryDraft => ({
  note: "Called the other side",
  date: "2026-12-14",
  dateText: "14/12/2026",
  from: "",
  to: "",
  kind: "note",
  billable: true,
  link: "",
  ...change,
});

const next = (change: Partial<NextStepDraft> = {}): NextStepDraft => ({
  title: "",
  ownerPersonId: "owner-1",
  date: "2026-12-15",
  dateText: "15/12/2026",
  isDeadline: false,
  ...change,
});

describe("parseTimeInput", () => {
  it("accepts H:mm, HH:mm and HH.mm and writes HH:mm", () => {
    expect(parseTimeInput("9:05")).toBe("09:05");
    expect(parseTimeInput("10:15")).toBe("10:15");
    expect(parseTimeInput(" 10.15 ")).toBe("10:15");
  });
  it("refuses hours and minutes that do not exist and free text", () => {
    for (const text of ["24:00", "10:75", "1015", "ten", "", "10:5"]) expect(parseTimeInput(text), text).toBeNull();
  });
});

describe("checkEntry", () => {
  it("needs a note and a date", () => {
    const result = checkEntry(draft({ note: "   ", date: "" }), { withLink: true });
    expect(result).toEqual({ ok: false, errors: { note: "noteRequired", date: "dateRequired" } });
  });

  it("takes both times or neither, and the end after the start", () => {
    expect(checkEntry(draft({ from: "10:15" }), { withLink: true })).toMatchObject({
      ok: false,
      errors: { to: "timeBothRequired" },
    });
    expect(checkEntry(draft({ to: "10:15" }), { withLink: true })).toMatchObject({
      ok: false,
      errors: { from: "timeBothRequired" },
    });
    expect(checkEntry(draft({ from: "10:30", to: "10:15" }), { withLink: true })).toMatchObject({
      ok: false,
      errors: { to: "timeOrder" },
    });
    expect(checkEntry(draft({ from: "10:15", to: "10:15" }), { withLink: true })).toMatchObject({
      ok: false,
      errors: { to: "timeOrder" },
    });
    expect(checkEntry(draft({ from: "xx", to: "10:15" }), { withLink: true })).toMatchObject({
      ok: false,
      errors: { from: "timeInvalid" },
    });
    expect(checkEntry(draft({ from: "9:05", to: "10:15" }), { withLink: true })).toMatchObject({
      ok: true,
      value: { startTime: "09:05", endTime: "10:15" },
    });
  });

  it("sends only http and https links, and checks the link only when asked", () => {
    for (const link of [
      "javascript:alert(1)",
      "ftp://example.org/a",
      "dropbox.com/s/abc",
      "https://exa mple.org",
      "message:<abc@def>",
    ]) {
      expect(checkEntry(draft({ link }), { withLink: true }), link).toMatchObject({
        ok: false,
        errors: { link: "linkInvalid" },
      });
    }
    expect(checkEntry(draft({ link: "https://www.dropbox.com/s/abc/x.pdf" }), { withLink: true })).toMatchObject({
      ok: true,
      value: { link: "https://www.dropbox.com/s/abc/x.pdf" },
    });
    expect(checkEntry(draft({ link: "javascript:alert(1)" }), { withLink: false })).toMatchObject({
      ok: true,
      value: { link: null },
    });
  });

  it("refuses a note over the limit", () => {
    expect(checkEntry(draft({ note: "x".repeat(10_001) }), { withLink: true })).toMatchObject({
      ok: false,
      errors: { note: "noteTooLong" },
    });
  });
});

describe("isHttpLink", () => {
  it("is true for http and https with a host only", () => {
    expect(isHttpLink("http://example.org")).toBe(true);
    expect(isHttpLink("https://example.org/a?b=1")).toBe(true);
    expect(isHttpLink("https://")).toBe(false);
    expect(isHttpLink("mailto:a@b.org")).toBe(false);
  });
});

describe("checkNextStep", () => {
  it("is no step without a title", () => {
    expect(checkNextStep(next({ date: "" }))).toEqual({ ok: true, value: null });
  });
  it("needs a date with a title", () => {
    expect(checkNextStep(next({ title: "Call the client", date: "" }))).toEqual({
      ok: false,
      errors: { nextDate: "nextDateRequired" },
    });
  });
  it("carries owner, date and the deadline mark", () => {
    expect(checkNextStep(next({ title: " Call the client ", isDeadline: true }))).toEqual({
      ok: true,
      value: { title: "Call the client", ownerPersonId: "owner-1", dueOn: "2026-12-15", isDeadline: true },
    });
  });
});

describe("requests", () => {
  it("leaves out what was not asked for", () => {
    const entry = checkEntry(draft(), { withLink: true });
    if (!entry.ok) throw new Error("valid draft");
    expect(buildCreateRequest(entry.value, { nextStep: null })).toEqual({
      occurredOn: "2026-12-14",
      kind: "note",
      note: "Called the other side",
      billable: true,
    });
  });

  it("carries times, link, author, next step and the step to complete", () => {
    const entry = checkEntry(
      draft({ from: "10:15", to: "10:30", link: "https://www.dropbox.com/s/abc/x.pdf", kind: "call" }),
      { withLink: true },
    );
    if (!entry.ok) throw new Error("valid draft");
    const body = buildCreateRequest(entry.value, {
      authorPersonId: "author-1",
      nextStep: { title: "Call", ownerPersonId: "owner-1", dueOn: "2026-12-15", isDeadline: false },
      completeActionId: "step-1",
    });
    expect(body).toMatchObject({
      startTime: "10:15",
      endTime: "10:30",
      kind: "call",
      links: ["https://www.dropbox.com/s/abc/x.pdf"],
      authorPersonId: "author-1",
      nextStep: { title: "Call", ownerPersonId: "owner-1", dueOn: "2026-12-15", isDeadline: false },
      completeActionId: "step-1",
    });
  });

  it("never sends an author, a rate or links when updating, and clears the times with null", () => {
    const entry = checkEntry(draft({ link: "https://example.org" }), { withLink: false });
    if (!entry.ok) throw new Error("valid draft");
    const body = buildUpdateRequest(entry.value);
    expect(body).toEqual({
      occurredOn: "2026-12-14",
      kind: "note",
      note: "Called the other side",
      billable: true,
      startTime: null,
      endTime: null,
    });
    expect(Object.keys(body)).not.toContain("rateCents");
    expect(Object.keys(body)).not.toContain("authorPersonId");
  });
});

describe("hasContent", () => {
  it("asks about text, times, a link, a next step title or a file, not about a date or a kind", () => {
    expect(hasContent(draft({ note: "" }), next(), 0)).toBe(false);
    expect(hasContent(draft({ note: "", kind: "call", billable: false, date: "2026-01-01" }), next(), 0)).toBe(false);
    expect(hasContent(draft(), null, 0)).toBe(true);
    expect(hasContent(draft({ note: "", from: "10:00" }), null, 0)).toBe(true);
    expect(hasContent(draft({ note: "", link: "https://example.org" }), null, 0)).toBe(true);
    expect(hasContent(draft({ note: "" }), next({ title: "x" }), 0)).toBe(true);
    expect(hasContent(draft({ note: "" }), null, 1)).toBe(true);
  });
});

describe("refuseFile", () => {
  it("accepts the types of the contract by extension, in any case", () => {
    for (const name of [
      "a.pdf",
      "a.PDF",
      "a.jpeg",
      "a.png",
      "a.docx",
      "a.xlsx",
      "a.pptx",
      "a.doc",
      "a.xls",
      "a.ppt",
      "a.msg",
      "a.txt",
      "a.eml",
    ]) {
      expect(refuseFile({ name, size: 10 }), name).toBeNull();
    }
  });
  it("refuses other types and no extension", () => {
    for (const name of ["a.exe", "a.zip", "a.svg", "a", "a.pdf.exe", ".pdf.js"])
      expect(refuseFile({ name, size: 10 }), name).toBe("type");
  });
  it("refuses a file over 20 MB and takes exactly 20 MB", () => {
    expect(refuseFile({ name: "a.pdf", size: 20 * 1024 * 1024 })).toBeNull();
    expect(refuseFile({ name: "a.pdf", size: 20 * 1024 * 1024 + 1 })).toBe("tooLarge");
  });
});

describe("formatFileSize", () => {
  it("writes KB under a megabyte and MB with a decimal comma above", () => {
    expect(formatFileSize(10)).toBe("1 KB");
    expect(formatFileSize(340 * 1024)).toBe("340 KB");
    expect(formatFileSize(2.4 * 1024 * 1024)).toBe("2,4 MB");
  });
});
