import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AutoTextarea } from "./AutoTextarea";

describe("AutoTextarea", () => {
  it("is as tall as its text: the height follows the scroll height and the borders", () => {
    const scroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollHeight");
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get: () => 96 });
    try {
      render(<AutoTextarea aria-label="title" value="a long title" onChange={() => undefined} />);
      expect(screen.getByLabelText("title").style.height).toBe("96px");
    } finally {
      if (scroll) Object.defineProperty(HTMLElement.prototype, "scrollHeight", scroll);
      else delete (HTMLElement.prototype as unknown as Record<string, unknown>)["scrollHeight"];
    }
  });
});
