import type { PolygonPlaybackRate } from "./polygon-clock";
import { polygonSlotDurationMs } from "./polygon-offset";

type Sided = { readonly sides: number };

/**
 * The first shape sets the meter: a square is a 4/4 bar, a triangle a 3/4 bar, with
 * one of its vertices on each beat. Every other shape spreads evenly over that same
 * bar, so a triangle after a square plays 3 against 4. Beat mode's meter plays no part.
 */
export function polygonBarBeats(layers: readonly Sided[]): number {
  return layers.length > 0 ? Math.max(1, Math.min(16, Math.trunc(layers[0].sides))) : 4;
}

/** Time from one vertex to the next on a shape with this many sides. */
export function polygonVertexMs(bpm: number, rate: PolygonPlaybackRate, layers: readonly Sided[], sides: number): number {
  return polygonSlotDurationMs(bpm, rate, polygonBarBeats(layers), sides);
}
