import { describe, expect, it } from "vitest";
import { KeyedSerializer } from "../src/db/serializer.js";

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

describe("KeyedSerializer", () => {
  it("runs operations on the same key one at a time, in arrival order", async () => {
    const s = new KeyedSerializer();
    const log: string[] = [];
    let running = 0;
    let maxRunning = 0;

    const op = (name: string, ms: number) =>
      s.run("cust:1", async () => {
        running++;
        maxRunning = Math.max(maxRunning, running);
        log.push(`start ${name}`);
        await tick(ms);
        log.push(`end ${name}`);
        running--;
        return name;
      });

    // The first op is the slowest; FIFO must still hold.
    const results = await Promise.all([op("a", 20), op("b", 1), op("c", 5)]);

    expect(results).toEqual(["a", "b", "c"]);
    expect(maxRunning).toBe(1);
    expect(log).toEqual(["start a", "end a", "start b", "end b", "start c", "end c"]);
  });

  it("runs different keys concurrently", async () => {
    const s = new KeyedSerializer();
    let running = 0;
    let maxRunning = 0;
    const op = (key: string) =>
      s.run(key, async () => {
        running++;
        maxRunning = Math.max(maxRunning, running);
        await tick(10);
        running--;
      });

    await Promise.all([op("cust:1"), op("cust:2"), op("cust:3")]);
    expect(maxRunning).toBe(3);
  });

  it("a failing operation doesn't block the queue, and its error reaches its caller", async () => {
    const s = new KeyedSerializer();
    const failing = s.run("k", async () => {
      throw new Error("boom");
    });
    const next = s.run("k", async () => "ok");

    await expect(failing).rejects.toThrow("boom");
    await expect(next).resolves.toBe("ok");
  });

  it("forgets keys once their queue drains", async () => {
    const s = new KeyedSerializer();
    await Promise.all([s.run("a", async () => {}), s.run("b", async () => {})]);
    await tick(0);
    expect(s.activeKeys).toBe(0);
  });
});
