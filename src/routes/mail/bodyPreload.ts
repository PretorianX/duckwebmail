/** How many list-head messages to warm in the background. */
export const BODY_PRELOAD_AHEAD = 12;

/** Max concurrent silent body fetches. */
export const BODY_PRELOAD_CONCURRENCY = 2;

/**
 * Pick message ids from the loaded list that still need a body fetch.
 * Prefers list order (newest / current sort first).
 */
export function pickBodyPreloadIds(params: {
  ids: readonly string[];
  isLoaded: (id: string) => boolean;
  ahead?: number;
}): string[] {
  const ahead = params.ahead ?? BODY_PRELOAD_AHEAD;
  const out: string[] = [];
  for (const id of params.ids.slice(0, ahead)) {
    if (!params.isLoaded(id)) out.push(id);
  }
  return out;
}

type QueueItem = {
  start: () => void;
  cancel: () => void;
};

/**
 * Simple promise concurrency limiter for background body fetches.
 */
export function createConcurrencyLimiter(limit: number) {
  let active = 0;
  const queue: QueueItem[] = [];

  const pump = () => {
    while (active < limit && queue.length > 0) {
      const item = queue.shift();
      if (!item) return;
      active += 1;
      item.start();
    }
  };

  return {
    schedule<T>(fn: () => Promise<T>): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        let settled = false;
        const item: QueueItem = {
          start: () => {
            void fn()
              .then(
                (v) => {
                  if (!settled) {
                    settled = true;
                    resolve(v);
                  }
                },
                (err) => {
                  if (!settled) {
                    settled = true;
                    reject(err);
                  }
                }
              )
              .finally(() => {
                active -= 1;
                pump();
              });
          },
          cancel: () => {
            if (!settled) {
              settled = true;
              reject(new Error("preload-cancelled"));
            }
          }
        };
        queue.push(item);
        pump();
      });
    },
    /** Drop queued work that has not started (e.g. folder change). */
    clearPending(): void {
      while (queue.length > 0) {
        queue.shift()?.cancel();
      }
    }
  };
}
