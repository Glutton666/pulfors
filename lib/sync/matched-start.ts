import { readWallOffsetMs } from "./clock-map";

/** The result of matching by sound with no connection: it holds the clock difference too. */
export interface TotMatch {
  role: "reference" | "member";
  /** Move this phone's start by this much. 0 for the reference. */
  shiftMs: number;
  /** Date.now() minus performance.now() when it was measured. */
  wallOffsetMs: number;
}

let match: TotMatch | null = null;
export const getTotMatch = () => match;
export const setTotMatch = (next: TotMatch | null) => { match = next; };

const CLOCK_CHANGE_MS = 20;

/** The phone's clock was corrected, or it slept, since the match was made. */
export function isTotMatchStale(current = match, wallOffsetMs = readWallOffsetMs()): boolean {
  return !!current && Math.abs(wallOffsetMs - current.wallOffsetMs) > CLOCK_CHANGE_MS;
}

/** performance.now() at which a wall-clock start is due on this phone, match included. */
export function matchedStartAt(wallTargetMs: number, current = match, wallOffsetMs = readWallOffsetMs()): number {
  if (!current) return wallTargetMs - wallOffsetMs;
  const offset = isTotMatchStale(current, wallOffsetMs) ? wallOffsetMs : current.wallOffsetMs;
  return wallTargetMs - offset + current.shiftMs;
}

/** Set while a start must land together with other phones. */
export interface MatchedPlayback {
  /** Moves the sound only; the screen keeps the shared start time. */
  soundShiftMs: number;
}
let playback: MatchedPlayback | null = null;
export const getMatchedPlayback = () => playback;
export const setMatchedPlayback = (next: MatchedPlayback | null) => { playback = next; };
