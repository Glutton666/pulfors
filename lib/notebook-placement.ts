import type { StaffPage, StaffPoint, StaffStamp } from "./staff-notebook";
import { naturalPaperWidth, notebookStampEnvelope } from "./notebook-music-layout";
import { rowAt } from "./staff-notebook-layout";

/** Preserve insertion order, but never commit a cramped temporary position without reflow. */
export function sequentialNotebookPosition(page: StaffPage, previous: StaffStamp, stamp: StaffStamp, horizontalScale = 1) {
  const stamps = page.stamps ?? [], count = page.staffCount ?? 7;
  const ratio = Math.max(.01, horizontalScale);
  const row = rowAt(previous.y, count);
  const chord = previous.chordId
    ? stamps.filter((s) => s.chordId === previous.chordId && !s.attachTo) : [previous];
  const priorRight = Math.max(...chord.map((s) => s.x + notebookStampEnvelope(s, stamps).right / ratio));
  const ink = notebookStampEnvelope(stamp, stamps);
  const minimumX = priorRight + (ink.left + 12) / ratio;
  const next = stamps.filter((s) => !s.attachTo && !s.generated && !s.sectionStart &&
    rowAt(s.y, count) === row && s.x > previous.x && (!previous.chordId || s.chordId !== previous.chordId))
    .sort((a, b) => a.x - b.x)[0];
  if (next) {
    const nextChord = next.chordId ? stamps.filter((s) => s.chordId === next.chordId && !s.attachTo) : [next];
    const nextLeft = Math.min(...nextChord.map((s) => s.x - notebookStampEnvelope(s, stamps).left / ratio));
    const maximumX = nextLeft - (ink.right + 12) / ratio;
    const fits = minimumX <= maximumX;
    return { x: fits ? Math.max(minimumX, Math.min(maximumX, (previous.x + next.x) / 2))
      : (previous.x + next.x) / 2, y: previous.y, needsLayout: !fits };
  }
  return { x: minimumX, y: previous.y,
    needsLayout: minimumX + (ink.right + 12) / ratio > naturalPaperWidth(page) - 38 };
}

export type NotebookPlacementTarget = {
  directPoint?: StaffPoint;
  afterStamp?: StaffStamp;
  explicit: boolean;
};

export function resolveNotebookPlacementTarget(input: {
  caret?: { id?: string; point: StaffPoint } | null;
  sectionPoint?: StaffPoint;
  selectedStamp?: StaffStamp;
}): NotebookPlacementTarget {
  if (input.caret) {
    return input.caret.id
      ? { afterStamp: input.selectedStamp, explicit: true }
      : { directPoint: input.caret.point, explicit: true };
  }
  if (input.selectedStamp) {
    return { afterStamp: input.selectedStamp, explicit: true };
  }
  if (input.sectionPoint) return { directPoint: input.sectionPoint, explicit: true };
  return { explicit: false };
}
