/**
 * Server-side transaction serialization.
 *
 * CockroachDB already guarantees SERIALIZABLE isolation, but conflicting transactions are
 * resolved by aborting and retrying them, which wastes work under contention. This class
 * queues operations that touch the same key (e.g. the same customer) and runs them strictly
 * one after another in arrival order (FIFO), so conflicts on a hot key are avoided before
 * they reach the database. Operations on different keys still run concurrently.
 *
 * Scope: one server process. With several server instances, the database's own
 * serializable isolation remains the guarantee across instances.
 */
export class KeyedSerializer {
  private readonly tails = new Map<string, Promise<void>>();

  run<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(key) ?? Promise.resolve();
    // Wait for the previous holder to finish (success or failure), then run.
    const result = previous.then(fn);
    const tail = result.then(
      () => {},
      () => {},
    );
    this.tails.set(key, tail);
    void tail.then(() => {
      if (this.tails.get(key) === tail) this.tails.delete(key);
    });
    return result;
  }

  /** Number of keys that currently have queued or running work. */
  get activeKeys(): number {
    return this.tails.size;
  }
}

/** Lock key for every write that belongs to one customer (their profile, accounts and cards). */
export const customerKey = (custNbr: string) => `cust:${custNbr}`;
