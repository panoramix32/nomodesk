import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// The boundary must not pull the whole catalogue: importing the catalogue index would fail this test.
vi.mock("@/i18n/messages", () => {
  throw new Error("global-error must not import the whole catalogue");
});

import errors from "../../messages/el/errors.json";
import GlobalError from "./global-error";

describe("global error boundary", () => {
  it("renders the Greek error text from the errors namespace alone, with the digest", () => {
    const html = renderToStaticMarkup(<GlobalError error={Object.assign(new Error("x"), { digest: "dg-9" })} reset={() => {}} />);
    expect(html).toContain(errors.title);
    expect(html).toContain("dg-9");
    expect(html).toContain(errors.retry);
  });
});
