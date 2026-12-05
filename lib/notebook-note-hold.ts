import type { StaffPoint, StaffStamp } from "./staff-notebook";
import { defaultFlam, flamOffset, type NotebookFlam } from "./notebook-percussion";

export type HoldRect = { x: number; y: number; width: number; height: number };
export type NoteHoldLayout = {
  anchor: StaffPoint; left: HoldRect; right: HoldRect;
  grace: HoldRect[]; tremolo: HoldRect[]; cancel: HoldRect;
};
export type NoteHoldState = {
  id: string; stage: "category" | "grace" | "position" | "tremolo";
  layout: NoteHoldLayout; start: StaffPoint; point: StaffPoint;
  entry: StaffPoint; turn: StaffPoint; count: 0 | 1 | 2 | 3 | null;
  original?: NotebookFlam; flam: NotebookFlam; tremolo?: 1 | 2 | 3;
  baseOffset: number; units: number; cancelled: boolean;
  settling: boolean;
};
export type NoteHoldChange = { id: string; patch: Pick<StaffStamp, "flam" | "tremolo"> };
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
export const inHoldRect = (p: StaffPoint, r: HoldRect) =>
  p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;

/** One stage-coordinate layout is shared by rendering and hit testing. Never swap left and right. */
export function noteHoldLayout(point: StaffPoint, width: number, height: number): NoteHoldLayout {
  const cellWidth = Math.min(88, Math.max(48, (width - 64) / 3));
  const side = cellWidth + 10;
  const step = Math.min(44, Math.max(24, (height - 125) / 4));
  const anchor = {
    x: clamp(point.x, side + cellWidth / 2 + 6, width - side - cellWidth / 2 - 6),
    y: clamp(point.y, Math.min(96 + step * 3, height - step - 22), height - step - 22),
  };
  const cell = (x: number, y: number): HoldRect => ({ x: x - cellWidth / 2, y: y - 21, width: cellWidth, height: 42 });
  const option = (x: number, y: number): HoldRect => ({ x: x - cellWidth / 2,
    y: y - Math.min(42, step - 2) / 2, width: cellWidth, height: Math.min(42, step - 2) });
  return {
    anchor,
    left: cell(anchor.x - side, anchor.y), right: cell(anchor.x + side, anchor.y),
    grace: [option(anchor.x - side, anchor.y + step),
      ...[1, 2, 3].map(n => option(anchor.x - side, anchor.y - n * step))],
    tremolo: [0, 1, 2, 3].map(n => option(anchor.x + side, anchor.y + (n === 0 ? step : -n * step))),
    cancel: { x: width - 82, y: 8, width: 74, height: 44 },
  };
}
export function beginNoteHold(stamp: StaffStamp, point: StaffPoint, width: number, height: number, units: number): NoteHoldState {
  const flam = { ...(stamp.flam ?? defaultFlam) };
  return { id: stamp.id, stage: "category", layout: noteHoldLayout(point, width, height),
    start: point, point, entry: point, turn: point, count: null, original: stamp.flam, flam,
    baseOffset: flam.offset, units, tremolo: stamp.tremolo, cancelled: false,
    settling: Math.hypot(noteHoldLayout(point, width, height).anchor.x - point.x,
      noteHoldLayout(point, width, height).anchor.y - point.y) > 28 };
}
export function moveNoteHold(state: NoteHoldState, point: StaffPoint): NoteHoldState {
  const next = { ...state, point };
  const { layout } = state;
  if (state.stage === "position") {
    return { ...next, cancelled: inHoldRect(point, layout.cancel),
      flam: { ...state.flam, offset: flamOffset(state.baseOffset + (point.x - state.turn.x) * state.units, state.baseOffset) } };
  }
  if (state.stage === "category") {
    if (state.settling) return { ...next,
      settling: Math.hypot(point.x - layout.anchor.x, point.y - layout.anchor.y) > 24,
      start: point };
    const dx = point.x - state.start.x;
    if (dx < -14 && inHoldRect(point, layout.left))
      return { ...next, stage: "grace", entry: point, turn: point, count: null };
    if (dx > 14 && inHoldRect(point, layout.right))
      return { ...next, stage: "tremolo", entry: point, count: null };
    return next;
  }
  if (state.stage === "tremolo") {
    const armed = Math.hypot(point.x - state.entry.x, point.y - state.entry.y) >= 12;
    const index = armed ? layout.tremolo.findIndex(rect => inHoldRect(point, rect)) : -1;
    return { ...next, count: index < 0 ? null : index as 0 | 1 | 2 | 3 };
  }
  // Ignore small horizontal jitter. After a deliberate turn, lock the count and
  // rebase spacing to this exact point so the preview does not jump.
  const dx = point.x - state.turn.x, dy = point.y - state.turn.y;
  if (state.count && Math.abs(dx) >= 18 && Math.abs(dx) > Math.abs(dy) * 1.5) {
    return { ...next, stage: "position", turn: point, baseOffset: state.flam.offset,
      flam: { ...state.flam, count: state.count } };
  }
  const index = layout.grace.findIndex(rect => inHoldRect(point, rect));
  return { ...next, count: index < 0 ? null : index as 0 | 1 | 2 | 3,
    turn: Math.abs(dy) >= 8 ? point : state.turn };
}
export function finishNoteHold(state: NoteHoldState): NoteHoldChange | null {
  if (state.cancelled) return null;
  if (state.stage === "position") return { id: state.id, patch: { flam: state.flam } };
  if (state.stage === "grace" && state.count === 0) return { id: state.id, patch: { flam: undefined } };
  if (state.stage === "tremolo" && state.count !== null)
    return { id: state.id, patch: { tremolo: state.count || undefined } };
  return null;
}
