import * as Haptics from "expo-haptics";
import { vibrateBeat, type BeatVibration } from "@/modules/sparse-metronome/src";

/**
 * Android's impactAsync is a faint 50-60 ms buzz with no clear start, so a beat
 * uses the phone's own short effects. Set to false for the previous feel.
 */
const SHARP_BEATS = true;

const IMPACT = {
  strong: Haptics.ImpactFeedbackStyle.Heavy,
  normal: Haptics.ImpactFeedbackStyle.Light,
  light: Haptics.ImpactFeedbackStyle.Soft,
} as const;

export function fireBeatHaptic(strength: BeatVibration): void {
  try {
    if (SHARP_BEATS && vibrateBeat(strength)) return;
    Haptics.impactAsync(IMPACT[strength]);
  } catch {}
}
