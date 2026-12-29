import { TONE_CYCLE, TONE_PERIOD_MS, type ToneKind } from "./tone";

export interface TimedArrival { kind: ToneKind; /** Heard at, on the clock the tones are sent by. */ atMs: number }
export interface MatchResult {
  /** How late the tones arrived, in ms. Negative when they came early. */
  lateMs: number;
  /** Widest gap between the readings that were used. */
  spreadMs: number;
  used: number;
}

export const MATCH_READINGS = 6;
const MIN_READINGS = 4;
const AGREE_MS = 3;

const wrap = (value: number, period: number) => value - period * Math.round(value / period);
const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

/** Turns heard tones into one lateness, or null until enough of them agree. */
export function resolveMatch(arrivals: readonly TimedArrival[]): MatchResult | null {
  const cycle = TONE_PERIOD_MS * TONE_CYCLE;
  let best: number[] = [];
  // A rising tone names the exact second; the others only refine it.
  for (const anchor of arrivals) {
    if (anchor.kind !== "up") continue;
    const guess = wrap(anchor.atMs, cycle);
    const agreeing: number[] = [];
    for (const item of arrivals) {
      const step = Math.round((item.atMs - guess) / TONE_PERIOD_MS);
      const rising = ((step % TONE_CYCLE) + TONE_CYCLE) % TONE_CYCLE === 0;
      if (rising !== (item.kind === "up")) continue;
      const late = item.atMs - step * TONE_PERIOD_MS;
      if (Math.abs(late - guess) <= AGREE_MS) agreeing.push(late);
    }
    if (agreeing.length > best.length) best = agreeing;
  }
  if (best.length < MIN_READINGS) return null;
  const centre = median(best);
  const close = best.filter((value) => Math.abs(value - centre) <= AGREE_MS);
  return {
    lateMs: close.reduce((sum, value) => sum + value, 0) / close.length,
    spreadMs: Math.max(...close) - Math.min(...close),
    used: close.length,
  };
}

/**
 * How far to move this phone's sound so it lands together with the reference.
 * Both lateness values contain this phone's microphone delay, so it cancels.
 * Positive means start later.
 */
export function soundShiftMs(referenceLateMs: number, ownRoundTripMs: number): number {
  return referenceLateMs - ownRoundTripMs;
}
