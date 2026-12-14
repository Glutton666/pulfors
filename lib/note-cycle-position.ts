export interface CycleBoundaryDistances {
  positionMs: number;
  previousMs: number;
  nextMs: number;
  aligned: boolean;
}

export interface AdjacentCycleEnds {
  previousSeconds: number | null;
  nextSeconds: number | null;
}

const BOUNDARY_EPSILON_SECONDS = 0.0015;

/** Distances from a point in a repeating musical cycle to its surrounding boundaries. */
export function getCycleBoundaryDistances(
  elapsedMs: number,
  cycleDurationMs: number,
  toleranceMs = 25,
): CycleBoundaryDistances | null {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0 ||
      !Number.isFinite(cycleDurationMs) || cycleDurationMs <= 0 ||
      !Number.isFinite(toleranceMs) || toleranceMs < 0) return null;
  const positionMs = elapsedMs % cycleDurationMs;
  const previousMs = positionMs < 1 ? cycleDurationMs : positionMs;
  const nextMs = positionMs < 1 ? 0 : cycleDurationMs - positionMs;
  return {
    positionMs,
    previousMs,
    nextMs,
    aligned: Math.min(positionMs, cycleDurationMs - positionMs) < toleranceMs,
  };
}

/**
 * Previous and next completed cycle-end timestamps in media seconds around `mediaSeconds`.
 * When `mediaSeconds` already sits on a cycle boundary (within millisecond formatting tolerance),
 * returns one full cycle earlier and one full cycle later so repeated taps step cycle-by-cycle.
 */
export function getAdjacentCycleEnds({
  mediaSeconds,
  firstBeatSeconds,
  cycleDurationMs,
  speedRatio = 1,
  startSeconds,
  maxSeconds,
}: {
  mediaSeconds: number;
  firstBeatSeconds: number;
  cycleDurationMs: number;
  speedRatio?: number;
  startSeconds?: number;
  maxSeconds?: number;
}): AdjacentCycleEnds | null {
  if (!Number.isFinite(mediaSeconds) || !Number.isFinite(firstBeatSeconds) ||
      !Number.isFinite(cycleDurationMs) || cycleDurationMs <= 0 ||
      !Number.isFinite(speedRatio) || speedRatio <= 0 ||
      mediaSeconds < firstBeatSeconds) {
    return null;
  }
  const cycleMediaSeconds = (cycleDurationMs / 1000) / speedRatio;
  if (!Number.isFinite(cycleMediaSeconds) || cycleMediaSeconds <= 0) return null;

  const exactCycles = (mediaSeconds - firstBeatSeconds) / cycleMediaSeconds;
  const nearestCycle = Math.round(exactCycles);
  const nearestSeconds = firstBeatSeconds + nearestCycle * cycleMediaSeconds;
  const onBoundary = Math.abs(mediaSeconds - nearestSeconds) <= BOUNDARY_EPSILON_SECONDS;

  const previousCycle = onBoundary ? nearestCycle - 1 : Math.floor(exactCycles);
  const nextCycle = onBoundary ? nearestCycle + 1 : Math.ceil(exactCycles);

  const normalize = (cycleIndex: number): number | null => {
    if (cycleIndex < 1) return null;
    const rounded = Math.round((firstBeatSeconds + cycleIndex * cycleMediaSeconds) * 1000) / 1000;
    if (startSeconds !== undefined && Number.isFinite(startSeconds) && rounded <= startSeconds) {
      return null;
    }
    if (maxSeconds !== undefined && Number.isFinite(maxSeconds) && maxSeconds > 0 && rounded > maxSeconds) {
      return null;
    }
    return rounded;
  };

  return {
    previousSeconds: normalize(previousCycle),
    nextSeconds: normalize(nextCycle),
  };
}
