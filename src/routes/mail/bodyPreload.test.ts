import { describe, expect, test } from "vitest";

import { BODY_PRELOAD_AHEAD, createConcurrencyLimiter, pickBodyPreloadIds } from "./bodyPreload";

describe("pickBodyPreloadIds", () => {
  test("returns unloaded ids from the head of the list", () => {
    const ids = ["a", "b", "c", "d"];
    const loaded = new Set(["b"]);
    expect(
      pickBodyPreloadIds({
        ids,
        isLoaded: (id) => loaded.has(id),
        ahead: 3
      })
    ).toEqual(["a", "c"]);
  });

  test("respects ahead cap", () => {
    const ids = Array.from({ length: 20 }, (_, i) => `m${i}`);
    const picked = pickBodyPreloadIds({
      ids,
      isLoaded: () => false,
      ahead: BODY_PRELOAD_AHEAD
    });
    expect(picked).toHaveLength(BODY_PRELOAD_AHEAD);
    expect(picked[0]).toBe("m0");
    expect(picked.at(-1)).toBe(`m${BODY_PRELOAD_AHEAD - 1}`);
  });
});

describe("createConcurrencyLimiter", () => {
  test("runs at most N tasks at once", async () => {
    const limiter = createConcurrencyLimiter(2);
    let running = 0;
    let maxRunning = 0;

    const task = () =>
      limiter.schedule(async () => {
        running += 1;
        maxRunning = Math.max(maxRunning, running);
        await new Promise((r) => setTimeout(r, 20));
        running -= 1;
      });

    await Promise.all([task(), task(), task(), task()]);
    expect(maxRunning).toBe(2);
  });

  test("clearPending rejects work that has not started", async () => {
    const limiter = createConcurrencyLimiter(1);
    const started: string[] = [];

    const slow = limiter.schedule(async () => {
      started.push("slow");
      await new Promise((r) => setTimeout(r, 30));
    });

    let cancelledRan = false;
    const cancelled = limiter.schedule(async () => {
      cancelledRan = true;
    });

    limiter.clearPending();
    await expect(cancelled).rejects.toThrow(/preload-cancelled/);
    await slow;

    expect(started).toEqual(["slow"]);
    expect(cancelledRan).toBe(false);
  });
});
