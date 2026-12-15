import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ExternalLink, safeHttpUrl } from "./ExternalLink";

describe("safeHttpUrl", () => {
  it("keeps http and https addresses", () => {
    expect(safeHttpUrl("https://www.dropbox.com/home/a")).toBe("https://www.dropbox.com/home/a");
    expect(safeHttpUrl("http://example.test/x")).toBe("http://example.test/x");
  });

  it("refuses every other scheme and anything that is not an address", () => {
    for (const url of ["javascript:alert(1)", "data:text/html,x", "message:<id@host>", "mailto:a@b.c", "/relative", "", "  "]) {
      expect(safeHttpUrl(url), url).toBeNull();
    }
  });
});

describe("ExternalLink", () => {
  it("opens an http(s) address in a new tab without the opener", () => {
    render(<ExternalLink href="https://example.test/file">file</ExternalLink>);
    const link = screen.getByRole("link", { name: "file" });
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("shows any other address as plain text, not as a link", () => {
    render(<ExternalLink href="javascript:alert(1)">file</ExternalLink>);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("file")).toBeInTheDocument();
  });
});
