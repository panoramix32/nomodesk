import { Buffer } from "node:buffer";
import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterAll, afterEach, beforeAll } from "vitest";
import { server } from "./server";

// Async queries (findBy*, waitFor) wait up to 5 s before they give up; the 1 s default is tight on a shared two-core CI runner
// where several requests and renders queue up. The per-test limit (testTimeout, 15 s) still bounds a test that hangs.
configure({ asyncUtilTimeout: 5000 });

// jsdom replaces FormData, File and Blob with its own classes, and Node's fetch cannot send a jsdom FormData: Node 22
// never finishes the request, Node 24 sends "[object FormData]" under a wrong content-length and the request fails
// (UND_ERR_REQ_CONTENT_LENGTH_MISMATCH: on CI every upload of the composer tests failed as a network error). A browser
// sends its own FormData natively. The harness gives Node's fetch the same multipart message as plain bytes.
const JsdomFormData = globalThis.FormData;
function readBytes(blob: Blob): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(Buffer.from(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}
async function multipart(form: FormData): Promise<{ body: Buffer; contentType: string }> {
  const boundary = "----nomodesk-test-boundary";
  const quote = (text: string) => text.replace(/["\r\n]/g, "_");
  const parts: Buffer[] = [];
  for (const [name, value] of form.entries()) {
    const head =
      typeof value === "string"
        ? `Content-Disposition: form-data; name="${quote(name)}"\r\n\r\n`
        : `Content-Disposition: form-data; name="${quote(name)}"; filename="${quote(value.name)}"\r\nContent-Type: ${value.type || "application/octet-stream"}\r\n\r\n`;
    parts.push(
      Buffer.from(`--${boundary}\r\n${head}`),
      typeof value === "string" ? Buffer.from(value) : await readBytes(value),
      Buffer.from("\r\n"),
    );
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { body: Buffer.concat(parts), contentType: `multipart/form-data; boundary=${boundary}` };
}

beforeAll(() => {
  server.listen({ onUnhandledFrame: "error" });
  const send = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!(init?.body instanceof JsdomFormData)) return send(input, init);
    const { body, contentType } = await multipart(init.body);
    const headers = new Headers(init.headers);
    headers.set("content-type", contentType);
    return send(input, { ...init, headers, body });
  }) as typeof fetch;
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());

// jsdom does not implement scrolling; components that scroll to the top only need the call to exist.
window.scrollTo = () => {};
