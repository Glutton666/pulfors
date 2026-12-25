/** Mute this long before the boundary: JS timers run late, clicks have decayed by then. */
const EARLY_SECONDS = 0.04;

export interface LoopEndRequest {
  /** Position inside the file, in seconds. */
  readPosition: () => number;
  /** Seconds in the file before the first pass (silent lead-in). */
  originSeconds?: number;
  remainingSeconds: number;
  passSeconds: number;
  mute: () => void;
}

/**
 * Silences a looping native player at the end of the pass that ends in about
 * `remainingSeconds`. The files hold more than one pass, so switching looping
 * off would play too long. Follows the player's own position, which may trail
 * the measure clock by its start-up delay. Returns a cancel function.
 */
export function muteAtPassEnd(request: LoopEndRequest): () => void {
  const { readPosition, originSeconds = 0, remainingSeconds, passSeconds, mute } = request;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const read = () => {
    try { return readPosition(); } catch { return NaN; }
  };
  const first = read();
  if (!Number.isFinite(first) || !(passSeconds > 0)) {
    timer = setTimeout(mute, Math.max(0, remainingSeconds - EARLY_SECONDS) * 1000);
    return () => { if (timer) clearTimeout(timer); };
  }
  const passes = Math.max(1, Math.round((first - originSeconds + remainingSeconds) / passSeconds));
  const boundary = originSeconds + passes * passSeconds;
  let last = first;
  const step = () => {
    timer = null;
    const position = read();
    // A player that wrapped has passed its file end, the latest possible boundary.
    const wrapped = position < last - passSeconds / 2;
    const left = boundary - position - EARLY_SECONDS;
    if (!Number.isFinite(position) || wrapped || left <= 0.005) {
      mute();
      return;
    }
    last = position;
    timer = setTimeout(step, left * 1000);
  };
  step();
  return () => { if (timer) clearTimeout(timer); };
}
