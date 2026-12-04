import type { NotebookNoteRole, StaffPoint } from "./staff-notebook";
import { noteDurations } from "./notebook-note-picker";

/**
 * One-gesture note entry from the notebook drawer:
 *   pitch (up/down, left flick pins a chord pitch)
 *   → role (move right: S A N M, far left returns to pitch)
 *   → duration (move up, then up/down; left nudge toggles the dot)
 *   → release (in place: advance, inside the right stack zone: stack on this note).
 * Coming back to the start point during the role or duration stage cancels.
 */
export type SwipeRole = NotebookNoteRole | "rest";
/** Display order S, A, N, M. N is the ghost note, M is a rest. */
export const swipeRoles: readonly SwipeRole[] = ["strong", "normal", "ghost", "rest"];
export const swipeRoleLetter: Record<SwipeRole, string> = { strong: "S", normal: "A", ghost: "N", rest: "M" };
export type SwipeDuration = typeof noteDurations[number];
/** Short to long: moving up chooses a longer value. */
export const swipeDurations: readonly SwipeDuration[] = [...noteDurations].reverse();
export type SwipeStage = "pitch" | "role" | "duration";
export type SwipeRemembered = { glyph: SwipeDuration; role: NotebookNoteRole; dotted: boolean };

export const SWIPE = {
  pitchStep: 12,
  enter: 28,
  roleSlot: 38,
  back: 34,
  durationStep: 32,
  /** Smallest duration spacing when the screen has little room around the finger. */
  minDurationStep: 18,
  dot: 24,
  stack: 56,
  pin: 20,
  cancelRadius: 22,
  minPitch: -6,
  maxPitch: 12,
} as const;
/** Staff steps: 0 is the top line, 8 the bottom line, each step a line or space. */
export const SWIPE_MIDDLE_LINE = 4;

export type SwipeEntryState = {
  stage: SwipeStage;
  start: StaffPoint;
  last: StaffPoint;
  origin: StaffPoint;
  pitchBase: number;
  pitch: number;
  pinned: number[];
  pinArmed: boolean;
  role: SwipeRole;
  glyph: SwipeDuration;
  dotted: boolean;
  durationBase: number;
  /** Spacing used for this gesture's duration column (adapts to the room on screen). */
  durationStep: number;
  /** Window-space limits the duration column must stay inside. */
  bounds?: { top: number; bottom: number };
  dotArmed: boolean;
  stack: boolean;
  cancelHovered: boolean;
};

export type SwipeEntryResult = {
  glyph: string;
  role: NotebookNoteRole;
  dotted: boolean;
  /** Staff steps, primary first. Empty for a rest. */
  pitches: number[];
  finish: "advance" | "stack";
};

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const clampPitch = (n: number) => clamp(n, SWIPE.minPitch, SWIPE.maxPitch);

export function startSwipeEntry(remembered: SwipeRemembered, pitch: number, start: StaffPoint, bounds?: { top: number; bottom: number }): SwipeEntryState {
  const base = clampPitch(Math.round(Number.isFinite(pitch) ? pitch : SWIPE_MIDDLE_LINE));
  return {
    stage: "pitch", start, last: start, origin: start, pitchBase: base, pitch: base, pinned: [], pinArmed: true,
    role: remembered.role, glyph: remembered.glyph, dotted: remembered.dotted,
    durationBase: swipeDurations.indexOf(remembered.glyph), durationStep: SWIPE.durationStep, bounds, dotArmed: true, stack: false, cancelHovered: false,
  };
}

export function moveSwipeEntry(state: SwipeEntryState, point: StaffPoint): SwipeEntryState {
  const next: SwipeEntryState = { ...state, last: point, pinned: [...state.pinned] };
  // Pitch is chosen around the start point, so only later stages cancel by coming home.
  const home = Math.hypot(point.x - state.start.x, point.y - state.start.y);
  next.cancelHovered = next.stage !== "pitch" && home <= SWIPE.cancelRadius;
  if (next.cancelHovered) return next;
  const dx = point.x - next.origin.x, dy = point.y - next.origin.y;
  if (next.stage === "pitch") {
    next.pitch = clampPitch(next.pitchBase + Math.round(dy / SWIPE.pitchStep));
    if (dx <= -SWIPE.pin && next.pinArmed) {
      if (!next.pinned.includes(next.pitch)) next.pinned.push(next.pitch);
      next.pinArmed = false;
    } else if (dx >= 0) next.pinArmed = true;
    if (dx >= SWIPE.enter) {
      next.stage = "role";
      next.origin = point;
      next.role = swipeRoles[0];
    }
    return next;
  }
  if (next.stage === "role") {
    if (dx < -SWIPE.back) {
      // Continuing left after going back must not pin: re-arming needs a move to the right.
      return { ...next, stage: "pitch", origin: { x: point.x + SWIPE.pin, y: point.y }, pitchBase: next.pitch, pinArmed: false };
    }
    next.role = swipeRoles[clamp(Math.round(dx / SWIPE.roleSlot), 0, swipeRoles.length - 1)];
    if (dy <= -SWIPE.enter) {
      next.stage = "duration";
      next.origin = point;
      next.durationBase = swipeDurations.indexOf(next.glyph);
      next.durationStep = durationSpacing(next.durationBase, point.y, next.bounds);
      next.dotArmed = true;
      next.stack = false;
    }
    return next;
  }
  next.glyph = swipeDurations[clamp(next.durationBase + Math.round(-dy / next.durationStep), 0, swipeDurations.length - 1)];
  if (dx <= -SWIPE.dot) {
    if (next.dotArmed) { next.dotted = !next.dotted; next.dotArmed = false; }
  } else if (dx > -SWIPE.dot / 2) next.dotArmed = true;
  next.stack = next.role !== "rest" && dx >= SWIPE.stack;
  return next;
}

/** Every duration, shortest below and longest above, must stay reachable on screen. */
export function durationSpacing(base: number, y: number, bounds?: { top: number; bottom: number }) {
  if (!bounds) return SWIPE.durationStep;
  const below = base > 0 ? (bounds.bottom - y - 14) / base : Infinity;
  const longer = swipeDurations.length - 1 - base;
  const above = longer > 0 ? (y - bounds.top - 14) / longer : Infinity;
  return clamp(Math.floor(Math.min(below, above)), SWIPE.minDurationStep, SWIPE.durationStep);
}

/** Null means cancelled. A rest never stacks and has no pitch. */
export function finishSwipeEntry(state: SwipeEntryState): SwipeEntryResult | null {
  if (state.cancelHovered) return null;
  if (state.role === "rest") {
    return { glyph: `rest-${state.glyph}`, role: "normal", dotted: state.dotted, pitches: [], finish: "advance" };
  }
  const pitches = [state.pitch, ...state.pinned.filter((p) => p !== state.pitch)];
  return { glyph: state.glyph, role: state.role, dotted: state.dotted, pitches, finish: state.stack ? "stack" : "advance" };
}

/** What the next gesture starts from. Rests never replace the remembered note role. */
export function rememberSwipeEntry(previous: SwipeRemembered, result: SwipeEntryResult): SwipeRemembered {
  const glyph = result.glyph.replace(/^rest-/, "") as SwipeDuration;
  return { glyph, dotted: result.dotted, role: result.glyph.startsWith("rest-") ? previous.role : result.role };
}

/** Paper y of a staff step in the row that contains `y`. */
export function staffStepY(rowTop: number, staffTop: number, staffGap: number, step: number) {
  return rowTop + staffTop + step * staffGap / 2;
}
export function staffStepAt(y: number, rowTop: number, staffTop: number, staffGap: number) {
  return clampPitch(Math.round((y - rowTop - staffTop) / (staffGap / 2)));
}
