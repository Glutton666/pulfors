import type { ScaleValues } from "@/lib/scale";

export interface BeatSlotSize {
  width: number;
  height: number;
  dial: number;
}

/** The same dial, drawn smaller: every size it uses shrinks by the same ratio. */
export function scaleToDial(S: ScaleValues, dialSize: number): ScaleValues {
  const ratio = dialSize / S.dialSize;
  return {
    ...S,
    ms: (size, factor) => S.ms(size, factor) * ratio,
    dialSize,
    dialRadius: S.dialRadius * ratio,
    dotRadiusFromCenter: S.dotRadiusFromCenter * ratio,
    dotSize: S.dotSize * ratio,
  };
}
