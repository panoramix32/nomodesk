// The seed refuses to run; nothing was written or deleted.
export type SeedRefusal = "password" | "date" | "demo" | "not-empty" | "not-demo-data";

/** The message is safe to print (it never carries the password). */
export class SeedRefusedError extends Error {
  constructor(
    readonly reason: SeedRefusal,
    message: string,
  ) {
    super(message);
    this.name = "SeedRefusedError";
  }
}
