// An in-memory object store for the attachment tests: the same four calls as the API's `ObjectStore`
// (put, get, delete, status), handed to `createTestApp({ storage })`. Tests read `objects` to prove what was stored,
// what is byte-identical and what was removed. `putDelayMs` widens the window between a quota or count check and the
// row insert, so a race that a lock must prevent actually happens without one (the outcome of a correct
// implementation does not depend on the delay).
import { Readable } from "node:stream";

export class MemoryStore {
  readonly objects = new Map<string, { body: Buffer; contentType: string }>();
  /** Each `put` waits this long before it stores the object. */
  putDelayMs = 0;
  /** What `status()` answers. */
  state: "ok" | "off" | "error" = "ok";
  /** When set, `put` rejects with this error and stores nothing. */
  putFailure: Error | null = null;

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    if (this.putFailure) throw this.putFailure;
    if (this.putDelayMs > 0) await new Promise<void>((resolve) => setTimeout(resolve, this.putDelayMs));
    this.objects.set(key, { body: Buffer.from(body), contentType });
  }

  async get(key: string): Promise<Readable> {
    const object = this.objects.get(key);
    if (!object) throw Object.assign(new Error(`no such object: ${key}`), { code: "NoSuchKey" });
    return Readable.from([object.body]);
  }

  async delete(key: string): Promise<void> {
    this.objects.delete(key);
  }

  async status(): Promise<"ok" | "off" | "error"> {
    return this.state;
  }

  /** The keys of the stored objects, sorted. */
  keys(): string[] {
    return [...this.objects.keys()].sort();
  }
}
