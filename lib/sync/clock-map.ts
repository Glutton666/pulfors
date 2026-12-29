/**
 * Relates another clock (audio output, microphone, wall clock) to
 * performance.now(). Every reading arrives some time late but never early, so
 * the smallest difference seen recently is the trustworthy one.
 */
export function createClockMap(windowMs = 3000) {
  let samples: { at: number; delta: number }[] = [];
  return {
    add(performanceMs: number, otherMs: number) {
      samples.push({ at: performanceMs, delta: performanceMs - otherMs });
      samples = samples.filter((sample) => performanceMs - sample.at <= windowMs);
    },
    /** performanceMs = otherMs + delta; null before the first reading. */
    delta(): number | null {
      if (!samples.length) return null;
      return samples.reduce((least, sample) => Math.min(least, sample.delta), Infinity);
    },
  };
}

/** Date.now() moves in whole milliseconds; catch it on a step for the fraction. */
export function readWallOffsetMs(): number {
  const until = performance.now() + 2.2;
  let best = -Infinity;
  for (;;) {
    const now = performance.now();
    best = Math.max(best, Date.now() - now);
    if (now >= until) return best;
  }
}
