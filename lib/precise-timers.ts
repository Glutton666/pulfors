import { NATIVE_FRAME_MS } from "./native-frame";

/** Browsers cut a delay to whole milliseconds, so they may wake this much early. */
const EARLY_MS = 1;

/** Longest hold in one go. Past it, dense vertices give touches and drawing a turn. */
const MAX_HOLD_MS = 100;

interface Entry { readonly due: number; readonly run: () => void }

export interface PreciseTimers {
  /** Runs at a performance.now() time. Returns a cancel function. */
  add(due: number, run: () => void): () => void;
  /** Runs what is due within one frame, each at its own time, without waiting for a timer. */
  flush(): void;
}

/**
 * Timers that keep millisecond spacing. A plain native timer lands on the next screen
 * frame, which swallows a 5 ms vertex offset. These wake one frame early and hold JS
 * for the rest. All of them share one queue, so waiting for one never delays another.
 */
export function createPreciseTimers(
  frameMs: number,
  now: () => number = () => performance.now(),
): PreciseTimers {
  const queue: Entry[] = [];
  let armed: { timer: ReturnType<typeof setTimeout>; due: number } | null = null;
  let running = false;

  const arm = () => {
    const next = queue[0];
    if (armed && next && armed.due === next.due) return;
    if (armed) clearTimeout(armed.timer);
    armed = null;
    if (!next) return;
    const timer = setTimeout(() => { armed = null; flush(); }, Math.max(0, next.due - now() - frameMs));
    armed = { timer, due: next.due };
  };

  const flush = () => {
    if (running) return;
    running = true;
    const until = now() + MAX_HOLD_MS;
    try {
      while (queue.length > 0 && now() < until && queue[0].due - now() <= (frameMs || EARLY_MS)) {
        const { due, run } = queue.shift()!;
        if (frameMs > 0) while (now() < due) { /* hold until due */ }
        run();
      }
    } finally {
      running = false;
      arm();
    }
  };

  return {
    add(due, run) {
      const entry: Entry = { due, run };
      let at = queue.length;
      while (at > 0 && queue[at - 1].due > due) at--;
      queue.splice(at, 0, entry);
      if (!running) arm();
      return () => {
        const index = queue.indexOf(entry);
        if (index < 0) return;
        queue.splice(index, 1);
        if (!running) arm();
      };
    },
    flush,
  };
}

/** One queue for the engine pulse, the Polygon beats and the vertices. */
export const preciseTimers = createPreciseTimers(NATIVE_FRAME_MS);
