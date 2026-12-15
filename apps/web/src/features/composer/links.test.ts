import type { TimelineEvent } from "@nomodesk/shared";
import { describe, expect, it } from "vitest";
import { buildUpdateRequest, entryMatchesRequest, type ValidEntry } from "./form";
import {
  appendLink,
  checkLinkUrl,
  draftLinksOf,
  keptLinks,
  moveLink,
  sameLinkList,
  setLinkRemoved,
  toRequestLinks,
} from "./links";

const entry: ValidEntry = {
  note: "Σημείωση",
  occurredOn: "2026-12-14",
  startTime: null,
  endTime: null,
  kind: "note",
  billable: true,
  link: null,
};

const stored = [
  { url: "https://www.dropbox.com/s/a/one.pdf", label: null },
  { url: "https://www.dropbox.com/s/b/two.pdf", label: "Δεύτερο" },
  { url: "message://%3Cid%40test%3E", label: null },
];

describe("checkLinkUrl", () => {
  it("accepts https, http and message addresses and trims the text", () => {
    expect(checkLinkUrl("  https://www.dropbox.com/s/a/b.pdf ")).toEqual({ ok: true, url: "https://www.dropbox.com/s/a/b.pdf" });
    expect(checkLinkUrl("http://example.test/x").ok).toBe(true);
    expect(checkLinkUrl("message://%3Cid%40test%3E").ok).toBe(true);
  });

  it("refuses javascript:, data: and other schemes, an empty text and an address with a space", () => {
    for (const text of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,x", "ftp://example.test/x", "", "https://a b.test/"]) {
      expect(checkLinkUrl(text), text).toEqual({ ok: false, error: "linkInvalid" });
    }
  });

  it("says too long for 2 049 characters and accepts 2 048", () => {
    const base = "https://example.test/";
    expect(checkLinkUrl(base + "a".repeat(2048 - base.length)).ok).toBe(true);
    expect(checkLinkUrl(base + "a".repeat(2049 - base.length))).toEqual({ ok: false, error: "linkTooLong" });
  });

  it("names a control character and a lone surrogate before the address rule", () => {
    expect(checkLinkUrl("https://example.test/\u0007")).toEqual({ ok: false, error: "linkSingleLine" });
    expect(checkLinkUrl("https://example.test/\n")).toEqual({ ok: false, error: "linkSingleLine" });
    expect(checkLinkUrl("https://example.test/\ud800")).toEqual({ ok: false, error: "linkEncoding" });
  });
});

describe("the draft list of links", () => {
  it("starts as the stored list in the stored order", () => {
    const items = draftLinksOf(stored);
    expect(items.map((item) => item.url)).toEqual(stored.map((link) => link.url));
    expect(sameLinkList(keptLinks(items), stored)).toBe(true);
  });

  it("refuses the eleventh link and counts a removed one as free", () => {
    let items = draftLinksOf(Array.from({ length: 10 }, (_, i) => ({ url: `https://example.test/${i}`, label: null })));
    expect(appendLink(items, "https://example.test/new", "n10")).toEqual({ ok: false, error: "linksTooMany" });
    items = setLinkRemoved(items, items[0]!.key, true);
    const added = appendLink(items, "https://example.test/new", "n10");
    expect(added.ok).toBe(true);
    if (added.ok) expect(keptLinks(added.items).map((item) => item.url).at(-1)).toBe("https://example.test/new");
  });

  it("keeps the order typed: added links go last and moves swap with the neighbour that is kept", () => {
    let items = draftLinksOf(stored);
    items = setLinkRemoved(items, items[1]!.key, true);
    items = moveLink(items, items[2]!.key, -1);
    expect(keptLinks(items).map((item) => item.url)).toEqual([stored[2]!.url, stored[0]!.url]);
    expect(moveLink(items, items[0]!.key, -1).map((item) => item.key)).toEqual(items.map((item) => item.key));
  });

  it("brings a removed link back at its place", () => {
    const items = draftLinksOf(stored);
    const removed = setLinkRemoved(items, items[1]!.key, true);
    expect(keptLinks(removed)).toHaveLength(2);
    expect(sameLinkList(keptLinks(setLinkRemoved(removed, items[1]!.key, false)), stored)).toBe(true);
  });

  it("compares addresses, labels and order", () => {
    expect(sameLinkList(stored, [...stored].reverse())).toBe(false);
    expect(sameLinkList([{ url: "https://a.test" }], [{ url: "https://a.test", label: null }])).toBe(true);
    expect(sameLinkList([{ url: "https://a.test", label: "x" }], [{ url: "https://a.test", label: null }])).toBe(false);
  });
});

describe("buildUpdateRequest with links", () => {
  it("leaves the links key out unless a list is passed", () => {
    expect(Object.keys(buildUpdateRequest(entry))).not.toContain("links");
  });

  it("sends the whole ordered list with its labels", () => {
    expect(buildUpdateRequest(entry, stored).links).toEqual(toRequestLinks(stored));
    expect(buildUpdateRequest(entry, []).links).toEqual([]);
  });
});

describe("entryMatchesRequest", () => {
  const event = {
    occurredOn: "2026-12-14",
    startTime: null,
    endTime: null,
    kind: "note",
    note: "Σημείωση",
    billable: true,
    links: stored.map((link, i) => ({ id: `l${i}`, kind: "other", ...link })),
  } as unknown as TimelineEvent;

  it("is true when the stored entry holds every field and the list in order", () => {
    expect(entryMatchesRequest(event, buildUpdateRequest(entry, stored))).toBe(true);
    expect(entryMatchesRequest(event, buildUpdateRequest(entry))).toBe(true);
  });

  it("is false for another note, another order or another list", () => {
    expect(entryMatchesRequest(event, buildUpdateRequest({ ...entry, note: "Άλλη" }))).toBe(false);
    expect(entryMatchesRequest(event, buildUpdateRequest(entry, [...stored].reverse()))).toBe(false);
    expect(entryMatchesRequest(event, buildUpdateRequest(entry, stored.slice(0, 2)))).toBe(false);
  });
});
