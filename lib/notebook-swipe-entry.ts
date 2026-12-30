import type { NotebookNoteRole, StaffPoint } from "./staff-notebook";
import { noteDurations } from "./notebook-note-picker";

/**
 * One-gesture note entry from the notebook drawer:
 *   pitch (up/down, left cancels)
 *   → role (move right: note roles/rest, left end returns, right end cancels)
 *   → duration (up/down; below the shortest returns to role; left toggles the dot)
 *   → release (in place: advance, inside the right stack zone: stack on this note).
 * Release in the cancel area to cancel (at the start point in unbounded callers).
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
  directionRatio: 1.5,
  directionSlop: 6,
  roleSlot: 44,
  back: 34,
  durationStep: 56,
  /** Room for a full-size selected note and its instruction, even in landscape. */
  headerHeight: 76,
  /** Smallest duration spacing when the screen has little room around the finger. */
  minDurationStep: 18,
  dot: 24,
  stack: 56,
  pin: 20,
  cancelRadius: 22,
  minPitch: -6,
  maxPitch: 12,
  edgeZone: 24,
  edgeInterval: 180,
} as const;
/** Staff steps: 0 is the top line, 8 the bottom line, each step a line or space. */
export const SWIPE_MIDDLE_LINE = 4;

export type SwipeEntryState = {
  stage: SwipeStage;
  start: StaffPoint;
  last: StaffPoint;
  origin: StaffPoint;
  /** Recent direction change, separate from fixed visual/hit-test origins. */
  turnOrigin: StaffPoint;
  pitchBase: number;
  pitch: number;
  /** Fractional pitch accumulates finger deltas; clamping never leaves dead travel. */
  pitchPosition: number;
  pitchEdge: -1 | 0 | 1;
  pinned: number[];
  pinArmed: boolean;
  role: SwipeRole;
  glyph: SwipeDuration;
  dotted: boolean;
  durationBase: number;
  /** Spacing used for this gesture's duration column (adapts to the room on screen). */
  durationStep: number;
  /** Window-space limits the duration column must stay inside. */
  bounds?: SwipeBounds;
  /** A relocated stage must be reached before its dot/back/stack actions are armed. */
  settling: boolean;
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
export type SwipeBounds = { top: number; bottom: number; width?: number };

export function startSwipeEntry(remembered: SwipeRemembered, pitch: number, start: StaffPoint, bounds?: SwipeBounds): SwipeEntryState {
  const base = clampPitch(Math.round(Number.isFinite(pitch) ? pitch : SWIPE_MIDDLE_LINE));
  return {
    stage: "pitch", start, last: start, origin: start, turnOrigin: start, pitchBase: base, pitch: base, pitchPosition: base, pitchEdge: 0, pinned: [], pinArmed: true, settling: false,
    role: remembered.role, glyph: remembered.glyph, dotted: remembered.dotted,
    durationBase: swipeDurations.indexOf(remembered.glyph), durationStep: SWIPE.durationStep, bounds, dotArmed: true, stack: false, cancelHovered: false,
  };
}

export function moveSwipeEntry(state: SwipeEntryState, point: StaffPoint): SwipeEntryState {
  const next: SwipeEntryState = { ...state, last: point, pinned: [...state.pinned] };
  // A fresh pitch press never cancels itself. Role commands wait until the
  // fixed row has been reached, so repositioning cannot trigger either end.
  // The length column is far from its cancel area, so that one always works.
  const homePoint = swipeCancelPoint(state);
  const home = Math.hypot(point.x - homePoint.x, point.y - homePoint.y);
  next.cancelHovered = next.stage !== "pitch" && (!next.settling || next.stage === "duration") && home <= SWIPE.cancelRadius;
  if (next.cancelHovered) return next;
  if (next.settling) {
    // Repositioning toward a visible column is not a dot toggle, pitch-back, or stack.
    const targetX = next.origin.x + (next.stage === "role" ? swipeRoles.indexOf(next.role) * SWIPE.roleSlot : 0);
    next.settling = Math.abs(point.x - targetX) > 16 || Math.abs(point.y - next.origin.y) > 14;
    next.turnOrigin = point;
    return next;
  }
  const dx = point.x - next.origin.x, dy = point.y - next.origin.y;
  if (next.stage === "pitch") {
    const turnX = point.x - next.turnOrigin.x;
    const turnY = Math.abs(point.y - next.turnOrigin.y);
    const leftTurn = -turnX >= SWIPE.enter && -turnX >= turnY * SWIPE.directionRatio;
    if (leftTurn) {
      next.cancelHovered = true;
      next.pitchEdge = 0;
      return next;
    }
    next.pitchPosition = clampPitch(next.pitchPosition + (point.y - state.last.y) / SWIPE.pitchStep);
    next.pitch = Math.round(next.pitchPosition);
    next.pitchEdge = !next.bounds ? 0 : point.y <= next.bounds.top + SWIPE.edgeZone && point.y < state.last.y ? -1
      : point.y >= next.bounds.bottom - SWIPE.edgeZone && point.y > state.last.y ? 1
        : point.y === state.last.y ? next.pitchEdge : 0;
    // Vertical pitch movement continually resets horizontal drift. Unlike
    // comparing the whole swipe's dx/dy, this still allows a right turn after
    // raising the pitch a long way, and is independent of move-event frequency.
    const rightTurn = turnX >= SWIPE.enter && turnX >= turnY * SWIPE.directionRatio;
    if (turnY >= SWIPE.directionSlop && turnX < turnY * SWIPE.directionRatio) next.turnOrigin = point;
    if (rightTurn) {
      next.stage = "role";
      next.origin = roleOrigin(point, next.bounds);
      next.turnOrigin = point;
      next.settling = Math.hypot(next.origin.x - point.x, next.origin.y - point.y) > 16;
      next.role = swipeRoles[0];
    }
    return next;
  }
  if (next.stage === "role") {
    if (dx < -SWIPE.back) {
      return { ...next, stage: "pitch", origin: point, turnOrigin: point, pitchPosition: next.pitch, pitchEdge: 0, pinArmed: false };
    }
    next.role = swipeRoles[clamp(Math.round(dx / SWIPE.roleSlot), 0, swipeRoles.length - 1)];
    const turnX = Math.abs(point.x - next.turnOrigin.x);
    const turnUp = next.turnOrigin.y - point.y;
    const upTurn = turnUp >= SWIPE.enter && turnUp >= turnX * SWIPE.directionRatio;
    if (turnX >= SWIPE.directionSlop && turnUp < turnX * SWIPE.directionRatio) next.turnOrigin = point;
    if (upTurn) {
      next.stage = "duration";
      next.durationBase = swipeDurations.indexOf(next.glyph);
      next.durationStep = durationSpacing(next.durationBase, point.y, next.bounds);
      next.origin = durationOrigin(point, next.durationBase, next.durationStep, next.bounds);
      next.turnOrigin = point;
      next.settling = Math.hypot(next.origin.x - point.x, next.origin.y - point.y) > 16;
      next.dotArmed = true;
      next.stack = false;
    }
    return next;
  }
  if (point.y > swipeDurationBackY(next)) {
    const origin = roleOrigin(point, next.bounds);
    const selectedX = origin.x + swipeRoles.indexOf(next.role) * SWIPE.roleSlot;
    return {
      ...next, stage: "role", glyph: swipeDurations[0], origin, turnOrigin: point,
      settling: Math.hypot(selectedX - point.x, origin.y - point.y) > 16,
      dotArmed: true, stack: false, cancelHovered: false,
    };
  }
  next.glyph = swipeDurations[clamp(next.durationBase + Math.round(-dy / next.durationStep), 0, swipeDurations.length - 1)];
  if (dx <= -SWIPE.dot) {
    if (next.dotArmed) { next.dotted = !next.dotted; next.dotArmed = false; }
  } else if (dx > -SWIPE.dot / 2) next.dotArmed = true;
  next.stack = next.role !== "rest" && dx >= SWIPE.stack;
  return next;
}

/** Lower edge of the shortest duration cell, shared by the gesture and its hint. */
export function swipeDurationBackY(state: SwipeEntryState): number {
  return state.origin.y + (state.durationBase + 0.5) * state.durationStep;
}

/** Hold at a screen edge to reach pitches that cannot fit in the remaining drag room. */
export function advanceSwipePitchAtEdge(state: SwipeEntryState): SwipeEntryState {
  if (state.stage !== "pitch" || !state.bounds || state.cancelHovered) return state;
  const { top, bottom } = state.bounds;
  const direction = state.last.y <= top + SWIPE.edgeZone && state.pitchEdge === -1 ? -1
    : state.last.y >= bottom - SWIPE.edgeZone && state.pitchEdge === 1 ? 1 : 0;
  if (!direction) return state;
  const pitch = clampPitch(state.pitch + direction);
  return pitch === state.pitch ? state : { ...state, pitch, pitchPosition: pitch };
}

export function roleOrigin(point: StaffPoint, bounds?: SwipeBounds): StaffPoint {
  if (!bounds) return point;
  if (bounds.width) {
    // Centre the whole row, not its first item, above the bottom drawer.
    // Pitch travel and backtracking must not relocate the next stage.
    return {
      x: (bounds.width - SWIPE.roleSlot * (swipeRoles.length - 1)) / 2,
      y: clamp(bounds.bottom - 112, bounds.top + SWIPE.headerHeight + 48, bounds.bottom - 56),
    };
  }
  return {
    x: bounds.width ? clamp(point.x, 54, bounds.width - 18 - SWIPE.roleSlot * 3) : point.x,
    y: clamp(point.y, bounds.top + (bounds.width ? SWIPE.headerHeight : 0) + 20 + SWIPE.enter, bounds.bottom - (bounds.width ? 36 : 0) - 20),
  };
}

export function durationOrigin(point: StaffPoint, base: number, spacing: number, bounds?: SwipeBounds): StaffPoint {
  if (!bounds) return point;
  if (bounds.width) {
    // Anchor the entire column. Only the selected item's origin changes with
    // the remembered duration; every glyph stays at its own stable coordinate.
    return {
      x: bounds.width / 2,
      y: bounds.bottom - durationFooter(bounds) - spacing / 2 - 2 - base * spacing,
    };
  }
  const margin = bounds.width ? spacing / 2 + 2 : 16;
  return {
    x: bounds.width ? clamp(point.x, 78, bounds.width - SWIPE.stack - 48) : point.x,
    y: clamp(point.y, bounds.top + (bounds.width ? SWIPE.headerHeight : 0) + margin + (swipeDurations.length - 1 - base) * spacing, bounds.bottom - (bounds.width ? 36 : 0) - margin - base * spacing),
  };
}

/** Keep clear of the drawer where possible, without clipping short landscapes. */
function durationFooter(bounds: SwipeBounds) {
  return clamp(bounds.bottom - bounds.top - SWIPE.headerHeight - 8 - swipeDurations.length * SWIPE.minDurationStep, 36, 90);
}

export function swipeCancelPoint(state: SwipeEntryState): StaffPoint {
  if (state.stage === "pitch") {
    return {
      x: clamp(state.start.x - SWIPE.enter - 20, 30, (state.bounds?.width ?? Infinity) - 30),
      y: state.start.y,
    };
  }
  if (state.stage === "role") {
    return { x: state.origin.x + swipeRoles.length * SWIPE.roleSlot, y: state.origin.y };
  }
  return {
    x: state.bounds?.width ? 50 : state.start.x,
    // The whole area stays above the line that leads back to the role row, so
    // the finger can get there from every duration.
    y: state.bounds?.width ? swipeDurationBackY(state) - SWIPE.cancelRadius - 4 : state.start.y,
  };
}

/** Fixed for the lifetime of a swipe; never derived from the moving pointer. */
export function swipePreviewLayout(width: number, top: number, bottom: number, anchor: StaffPoint = { x: width / 2, y: bottom }) {
  const summaryWidth = Math.min(280, width - 16);
  const available = Math.max(0, Math.min(bottom, anchor.y) - top - 16);
  const staffHeight = Math.min(124, Math.max(64, available - 50));
  const staffY = clamp(anchor.y - staffHeight - 58, top + 8, bottom - staffHeight - 58);
  const summaryX = clamp(anchor.x - summaryWidth / 2, 8, width - summaryWidth - 8);
  return {
    summaryX, summaryY: staffY + staffHeight + 6, summaryWidth,
    staffX: summaryX + (summaryWidth - 104) / 2, staffY, staffHeight,
  };
}

/** Every duration, shortest below and longest above, must stay reachable on screen. */
export function durationSpacing(base: number, y: number, bounds?: SwipeBounds) {
  if (!bounds) return SWIPE.durationStep;
  if (bounds.width) {
    // The column is relocated as a whole by durationOrigin. A finger near the
    // drawer must not shrink all six notes when the screen has plenty of room.
    const available = bounds.bottom - bounds.top - SWIPE.headerHeight - durationFooter(bounds) - 8;
    return clamp(Math.floor(available / swipeDurations.length), SWIPE.minDurationStep, SWIPE.durationStep);
  }
  const margin = bounds.width ? 16 : 14;
  const below = base > 0 ? (bounds.bottom - (bounds.width ? 36 : 0) - y - margin) / base : Infinity;
  const longer = swipeDurations.length - 1 - base;
  const above = longer > 0 ? (y - bounds.top - margin) / longer : Infinity;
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
