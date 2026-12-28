import type { ScaleValues } from "@/lib/scale";

export interface BeatSlotSize {
  width: number;
  height: number;
  dial: number;
}

/**
 * Largest dial for the slot. It may rise between the two button groups of the row above,
 * as long as the circle stays clear of both.
 */
export function fitBeatSlotDial(width: number, height: number, headerHeight: number, headerSideWidth: number): BeatSlotSize {
  const inSlot = Math.min(width, height);
  const halfGap = width / 2 - headerSideWidth - 6;
  const raised = Math.min(width, height + headerHeight);
  const depth = raised - height;
  const halfChord = depth > 0 ? Math.sqrt(Math.max(0, depth * (raised - depth))) : 0;
  const dial = halfGap > 0 && raised > inSlot && halfChord <= halfGap ? raised : inSlot;
  return { width, height, dial: Math.max(0, dial) };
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
