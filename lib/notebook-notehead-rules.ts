import type { NotebookSettings } from "./staff-notebook";
import type { NoteHeadType } from "./score-types";
import { ROW_HEIGHT, STAFF_GAP, STAFF_TOP, rowAt } from "./staff-notebook-layout";

export const NOTEHEAD_STAFF_STEPS = [0, 1, 2, 3, 4, 5, 6, 7, 8] as const;
export const NOTE_HEAD_TYPES: NoteHeadType[] = ["normal", "cross", "cross_open", "open_circle", "diamond", "triangle", "slash"];

export function isNoteHeadType(value: unknown): value is NoteHeadType {
  return typeof value === "string" && NOTE_HEAD_TYPES.includes(value as NoteHeadType);
}

/** Resolve the position rule within each staff row; off-grid notes keep their own normal head. */
export function notebookNoteHeadAt(y: number, staffCount: number, settings?: Partial<NotebookSettings>): NoteHeadType | undefined {
  if (!settings?.noteheadByStaffPositionEnabled) return undefined;
  const row = rowAt(y, staffCount);
  const stepSize = STAFF_GAP / 2;
  const step = Math.round((y - row * ROW_HEIGHT - STAFF_TOP) / stepSize);
  if (!NOTEHEAD_STAFF_STEPS.includes(step as typeof NOTEHEAD_STAFF_STEPS[number])) return undefined;
  const snappedY = row * ROW_HEIGHT + STAFF_TOP + step * stepSize;
  if (Math.abs(y - snappedY) > stepSize / 2 - 0.25) return undefined;
  return settings.noteheadByStaffStep?.[step];
}

export function noteheadStepLabel(step: number, ko: boolean) {
  if (step === 0) return ko ? "맨 윗선" : "Top line";
  if (step === 1) return ko ? "윗칸" : "Space below top";
  if (step === 2) return ko ? "위에서 2번째 선" : "2nd line";
  if (step === 3) return ko ? "위쪽 가운데 칸" : "Space above middle";
  if (step === 4) return ko ? "가운데선" : "Middle line";
  if (step === 5) return ko ? "아래쪽 가운데 칸" : "Space below middle";
  if (step === 6) return ko ? "아래에서 2번째 선" : "4th line";
  if (step === 7) return ko ? "아랫칸" : "Space above bottom";
  return ko ? "맨 아랫선" : "Bottom line";
}
