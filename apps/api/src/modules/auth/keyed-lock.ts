// A per-key mutex in process memory (one API instance, ADR-6). The sign-in route runs check -> verify -> hit under the
// lock of its limiter key, so parallel attempts on one key cannot all read the counter before any failure is counted.
// Entries exist only while a key has work in flight.

export type KeyedLock = <T>(key: string, fn: () => Promise<T>) => Promise<T>;

export function createKeyedLock(): KeyedLock & { readonly size: () => number } {
  const tails = new Map<string, Promise<void>>();

  const run = async <T>(key: string, fn: () => Promise<T>): Promise<T> => {
    const previous = tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const done = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.then(() => done);
    tails.set(key, tail);
    await previous;
    try {
      return await fn();
    } finally {
      release();
      if (tails.get(key) === tail) tails.delete(key);
    }
  };

  return Object.assign(run, { size: () => tails.size });
}
