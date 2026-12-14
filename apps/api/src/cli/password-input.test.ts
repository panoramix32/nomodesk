import { PassThrough, Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { firstLine, readPassword, readPiped } from "./password-input.js";

describe("set-password input", () => {
  it("firstLine keeps the first line without its ending", () => {
    expect(firstLine("twelve-chars\n")).toBe("twelve-chars");
    expect(firstLine("pw with spaces\r\nsecond")).toBe("pw with spaces");
    expect(firstLine("no-newline")).toBe("no-newline");
    expect(firstLine("")).toBe("");
  });

  it("reads piped input to its end and takes the first line", async () => {
    expect(await readPiped(Readable.from([Buffer.from("abc"), Buffer.from("def\nrest")]))).toBe("abcdef\nrest");
    const prompt = new PassThrough();
    expect(await readPassword(Readable.from(["piped-password-1\n"]), prompt)).toBe("piped-password-1");
    expect(prompt.read()).toBeNull();
  });

  it("on a terminal it reads one hidden line, handles backspace and restores the mode", async () => {
    const input = new PassThrough() as PassThrough & { isTTY: boolean; setRawMode: (mode: boolean) => void };
    const modes: boolean[] = [];
    input.isTTY = true;
    input.setRawMode = (mode) => {
      modes.push(mode);
    };
    const prompt = new PassThrough();
    const reading = readPassword(input, prompt);
    input.write("abcx\u007fdef\r");
    expect(await reading).toBe("abcdef");
    expect(modes).toEqual([true, false]);
    expect(String(prompt.read())).not.toContain("abc");
  });

  it("on a terminal Ctrl-C cancels", async () => {
    const input = new PassThrough() as PassThrough & { isTTY: boolean; setRawMode: (mode: boolean) => void };
    input.isTTY = true;
    input.setRawMode = () => {};
    const reading = readPassword(input, new PassThrough());
    input.write("ab\u0003");
    await expect(reading).rejects.toThrow("cancelled");
  });
});
