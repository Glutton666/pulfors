export interface CycleBoundaryDistances {
  positionMs: number;
  previousMs: number;
  nextMs: number;
  aligned: boolean;
}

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
