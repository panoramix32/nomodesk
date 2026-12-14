// Reading a password for an operator command (SPEC §6): from standard input, never from the command line. Piped input
// is read to its end and the first line is the password. On a terminal the prompt goes to stderr and the typed
// characters are not echoed.

/** The first line of piped input, without its line ending. */
export function firstLine(input: string): string {
  const end = input.search(/\r?\n/);
  return end === -1 ? input : input.slice(0, end);
}

export interface PasswordStream extends NodeJS.ReadableStream {
  isTTY?: boolean;
  setRawMode?: (mode: boolean) => unknown;
}

/** Reads piped input to its end. */
export async function readPiped(stream: NodeJS.ReadableStream): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : (chunk as Buffer));
  return Buffer.concat(chunks).toString("utf8");
}

/** Reads one line from a terminal without echoing it; rejects on Ctrl-C. */
function readHidden(stream: PasswordStream, prompt: NodeJS.WritableStream): Promise<string> {
  return new Promise((resolve, reject) => {
    let value = "";
    prompt.write("Νέος κωδικός: ");
    stream.setRawMode?.(true);
    stream.resume();
    const finish = (error?: Error) => {
      stream.setRawMode?.(false);
      stream.pause();
      stream.removeListener("data", onData);
      prompt.write("\n");
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (chunk: Buffer | string) => {
      for (const char of chunk.toString("utf8")) {
        if (char === "\r" || char === "\n") return finish();
        if (char === "\u0003") return finish(new Error("cancelled"));
        if (char === "\u007f" || char === "\b") value = value.slice(0, -1);
        else value += char;
      }
    };
    stream.on("data", onData);
  });
}

export async function readPassword(stream: PasswordStream, prompt: NodeJS.WritableStream): Promise<string> {
  if (stream.isTTY && typeof stream.setRawMode === "function") return readHidden(stream, prompt);
  return firstLine(await readPiped(stream));
}
