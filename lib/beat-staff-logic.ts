import type { BeatType } from "@/lib/metronome-engine";
import { getStaffRhythmNotation } from "@/lib/staff-rhythm-notation";

export type BeatStaffLayout = number[][];
export type BeatStaffCellRects = Record<number, { x: number; y: number; w: number; h: number }>;

export const MIN_BEATS = 1;
export const MAX_BEATS = 16;

export function findBeatStaffCellTarget(pageX: number, pageY: number, rects: BeatStaffCellRects): number | null {
  for (const [key, rect] of Object.entries(rects)) {
    if (pageX >= rect.x && pageX <= rect.x + rect.w && pageY >= rect.y && pageY <= rect.y + rect.h) return Number(key);
  }
  return null;
}

/** Beat staff uses the meter numerator as its cell count, capped by the UI limit. */
export function getBeatStaffRows(count: number): BeatStaffLayout {
  const safe = Math.max(1, Math.min(16, Math.floor(count)));
  if (safe <= 4) return [Array.from({ length: safe }, (_, i) => i)];
  return Array.from({ length: Math.ceil(safe / 4) }, (_, row) =>
    Array.from({ length: Math.min(4, safe - row * 4) }, (_, column) => row * 4 + column),
  );
}

export function getBeatStaffCellHeight(
  windowWidth: number,
  windowHeight: number,
  rowCount: number,
): number {
  const landscape = windowWidth > windowHeight;
  // Keep rows tight so the top mode dial and the ad banner have their own space.
  const gridBudget = windowHeight * (landscape ? 0.44 : 0.28);
  const minimum = landscape && rowCount >= 3 ? 30 : 44;
  return Math.max(minimum, Math.min(68, gridBudget / Math.max(1, rowCount)));
}

const ENGLISH_VALUES: Record<number, string> = { 1: "Whole", 2: "Half", 4: "Quarter", 8: "8th", 16: "16th", 32: "32nd", 64: "64th" };

/** Names the note values written on one staff line, e.g. "4분음표 · 8분 셋잇단". */
export function getBeatStaffRowLabel(
  groups: readonly (readonly BeatType[])[],
  denominator: 2 | 4 | 8,
  language: "ko" | "en",
): string {
  const names = groups.map((cells) => {
    const count = Math.max(1, cells.length);
    const { noteValueDenominator: value, isTuplet } = getStaffRhythmNotation(denominator, count);
    if (language === "ko") {
      return isTuplet ? `${value}분 ${count === 3 ? "셋" : count}잇단` : `${value}분음표`;
    }
    const name = ENGLISH_VALUES[value] ?? `1/${value}`;
    return isTuplet ? `${name} ${count === 3 ? "triplet" : `×${count}`}` : name;
  });
  return Array.from(new Set(names)).join(" · ");
}

export function nextBeatCountForStaffAdd(count: number): number | null {
  return count >= MIN_BEATS && count < MAX_BEATS ? count + 1 : null;
}

export function addBeatStaffBeat(
  beatsPerMeasure: number,
  beatTypes: BeatType[],
  beatSubdivisions: Record<string, BeatType[]>,
) {
  if (beatsPerMeasure >= MAX_BEATS) return { beatsPerMeasure, beatTypes, beatSubdivisions };
  return {
    beatsPerMeasure: beatsPerMeasure + 1,
    beatTypes: [...beatTypes, "normal" as BeatType],
    beatSubdivisions,
  };
}

export function deleteBeatStaffBeat(
  index: number,
  beatTypes: BeatType[],
  beatSubdivisions: Record<string, BeatType[]>,
) {
  if (index < 0 || index >= beatTypes.length || beatTypes.length <= 1) {
    return { beatTypes, beatSubdivisions };
  }
  const nextSubs: Record<string, BeatType[]> = {};
  Object.entries(beatSubdivisions).forEach(([key, value]) => {
    const old = Number(key);
    if (old < index) nextSubs[key] = value;
    else if (old > index) nextSubs[String(old - 1)] = value;
  });
  return { beatTypes: beatTypes.filter((_, i) => i !== index), beatSubdivisions: nextSubs };
}