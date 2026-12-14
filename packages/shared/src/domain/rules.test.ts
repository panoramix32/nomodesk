import { describe, expect, it } from "vitest";
import { formatMatterCode, parseMatterCode } from "./codes.js";
import { EventLinkInput, dropboxUrl, inferLinkKind, isAllowedLinkUrl } from "./links.js";
import { eventAmountCents, grossCents, invoiceStatus, minutesBetween } from "./money.js";

describe("matter codes", () => {
  it("pads the sequence to three digits", () => {
    expect(formatMatterCode(2026, 67)).toBe("Φ-2026/067");
    expect(formatMatterCode(2027, 1)).toBe("Φ-2027/001");
    expect(formatMatterCode(2027, 1234)).toBe("Φ-2027/1234");
  });

  it("round-trips and refuses invalid parts", () => {
    expect(parseMatterCode("Φ-2026/045")).toEqual({ year: 2026, seq: 45 });
    expect(parseMatterCode("F-2026/045")).toBeNull();
    expect(() => formatMatterCode(2026, 0)).toThrow(RangeError);
    expect(() => formatMatterCode(26, 1)).toThrow(RangeError);
  });
});

describe("amounts and durations", () => {
  it("rounds half up per event", () => {
    expect(eventAmountCents(20, 11_000)).toBe(3_667);
    expect(eventAmountCents(75, 6_000)).toBe(7_500);
    expect(eventAmountCents(1, 30)).toBe(1); // 0.5 rounds up
    expect(eventAmountCents(1, 29)).toBe(0);
    expect(eventAmountCents(0, 15_000)).toBe(0);
    expect(() => eventAmountCents(-1, 100)).toThrow(RangeError);
    expect(() => eventAmountCents(10, 1.5)).toThrow(RangeError);
  });

  it("measures a from-to range", () => {
    expect(minutesBetween("10:15", "10:30")).toBe(15);
    expect(minutesBetween("23:00", "23:59")).toBe(59);
    expect(minutesBetween("10:30", "10:30")).toBe(0);
    expect(() => minutesBetween("24:00", "10:00")).toThrow(RangeError);
  });

  it("derives gross amounts and invoice status", () => {
    expect(grossCents(100_000)).toBe(124_000);
    expect(grossCents(100_001, 2_400)).toBe(124_001);
    expect(invoiceStatus(0, 124_000)).toBe("unpaid");
    expect(invoiceStatus(50_000, 124_000)).toBe("partial");
    expect(invoiceStatus(124_000, 124_000)).toBe("paid");
  });
});

describe("links", () => {
  it("opens Dropbox paths under /home with encoded segments and keeps URLs", () => {
    expect(dropboxUrl("Πελάτες/ΒΟΡΤΥΠ")).toBe(
      `https://www.dropbox.com/home/${encodeURIComponent("Πελάτες")}/${encodeURIComponent("ΒΟΡΤΥΠ")}`,
    );
    expect(dropboxUrl("/Πελάτες/Α & Β #1/")).toBe(
      `https://www.dropbox.com/home/${encodeURIComponent("Πελάτες")}/${encodeURIComponent("Α & Β #1")}`,
    );
    expect(dropboxUrl("https://www.dropbox.com/scl/fo/abc")).toBe("https://www.dropbox.com/scl/fo/abc");
  });

  it("allows https, http and message links only", () => {
    expect(isAllowedLinkUrl("https://www.dropbox.com/s/x")).toBe(true);
    expect(isAllowedLinkUrl("http://example.org/a")).toBe(true);
    expect(isAllowedLinkUrl("message://%3Cabc@mail%3E")).toBe(true);
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "ftp://x.org", "https://", "https://a b.org", "message:", ""]) {
      expect(isAllowedLinkUrl(bad)).toBe(false);
    }
    expect(isAllowedLinkUrl(`https://example.org/${"a".repeat(2_048 - 20)}`)).toBe(true);
    expect(isAllowedLinkUrl(`https://example.org/${"a".repeat(2_049 - 20)}`)).toBe(false);
  });

  it("infers the kind of a link", () => {
    expect(inferLinkKind("https://www.dropbox.com/s/abc/ektesi.pdf")).toBe("dropbox");
    expect(inferLinkKind("https://dropbox.com/x")).toBe("dropbox");
    expect(inferLinkKind("https://notdropbox.com/x")).toBe("other");
    expect(inferLinkKind("message://%3Cabc@mail%3E")).toBe("email");
    expect(inferLinkKind("https://example.org")).toBe("other");
  });

  it("parses a link given as an object or as a bare URL", () => {
    expect(EventLinkInput.parse({ url: "https://www.dropbox.com/s/x", label: " Έκθεση " })).toEqual({
      url: "https://www.dropbox.com/s/x",
      label: "Έκθεση",
    });
    expect(EventLinkInput.parse("message://%3Cabc@mail%3E")).toEqual({ url: "message://%3Cabc@mail%3E", label: null });
    expect(EventLinkInput.safeParse({ url: "javascript:alert(1)" }).success).toBe(false);
    expect(EventLinkInput.safeParse({ url: "https://x.org", kind: "dropbox" }).success).toBe(false);
  });
});
