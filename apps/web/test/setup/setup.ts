import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterAll, afterEach, beforeAll } from "vitest";
import { server } from "./server";

// Async queries (findBy*, waitFor) wait up to 5 s before they give up; the 1 s default is tight on a shared two-core CI runner
// where several requests and renders queue up. The per-test limit (testTimeout, 15 s) still bounds a test that hangs.
configure({ asyncUtilTimeout: 5000 });

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());

// jsdom does not implement scrolling; components that scroll to the top only need the call to exist.
window.scrollTo = () => {};
