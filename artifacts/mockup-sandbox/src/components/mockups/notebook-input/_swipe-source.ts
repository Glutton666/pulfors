/**
 * Source-faithful local copy of lib/notebook-swipe-entry.ts.
 * This file is the DOM sandbox boundary; state transitions and geometry mirror source.
 */
export type SwipeStage = "pitch" | "role" | "duration";
export type SwipeRole = "strong" | "normal" | "ghost" | "rest";
export type SwipeDuration = "whole" | "half" | "quarter" | "eighth" | "sixteenth" | "thirty_second";
export type SwipePoint = { x: number; y: number };
export type SwipeRemembered = { glyph: SwipeDuration; role: Exclude<SwipeRole, "rest">; dotted: boolean };
export type SwipeState = {
  stage: SwipeStage; start: SwipePoint; last: SwipePoint; origin: SwipePoint; turnOrigin: SwipePoint;
  pitchBase: number; pitch: number; pitchPosition: number; pitchEdge: -1 | 0 | 1; pinned: number[];
  pinArmed: boolean; role: SwipeRole; glyph: SwipeDuration; dotted: boolean; durationBase: number;
  durationStep: number; bounds?: { top: number; bottom: number; width?: number }; settling: boolean;
  dotArmed: boolean; stack: boolean; cancelHovered: boolean;
};
export type SwipeResult = {
  glyph: string; role: Exclude<SwipeRole, "rest">; dotted: boolean; pitches: number[]; finish: "advance" | "stack";
};

export const SWIPE = {
  pitchStep: 12, enter: 28, directionRatio: 1.5, directionSlop: 6, roleSlot: 38, back: 34,
  durationStep: 56, headerHeight: 76, minDurationStep: 18, dot: 24, stack: 56, pin: 20,
  cancelRadius: 22, minPitch: -6, maxPitch: 12, edgeZone: 24, edgeInterval: 180,
} as const;
export const SWIPE_MIDDLE_LINE = 4;
export const swipeDurations: readonly SwipeDuration[] = ["thirty_second", "sixteenth", "eighth", "quarter", "half", "whole"];
export const swipeRoles: readonly SwipeRole[] = ["strong", "normal", "ghost", "rest"];
export const swipeRoleLetter: Record<SwipeRole, string> = { strong: "S", normal: "A", ghost: "N", rest: "M" };
/** Existing Current.tsx fixture coordinates; kept as a DOM boundary adapter. */
export const NOTEBOOK_BASELINE_CONTEXT = {
  viewport: { width: 390, height: 844 },
  colors: { chrome: "#0D1117", paper: "#FFFFFF", ink: "#191816", staff: "#111111", accent: "#D4A846" },
  dockHeight: 86,
  pickerTop: 84,
  dockTop: 758,
} as const;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const clampPitch = (n: number) => clamp(n, SWIPE.minPitch, SWIPE.maxPitch);

export function startSwipeEntry(remembered: SwipeRemembered, pitch: number, start: SwipePoint, bounds?: SwipeState["bounds"]): SwipeState;
/** Legacy fixture boundary used only by the untouched Current.tsx baseline. */
export function startSwipeEntry(glyph: SwipeDuration, role: Exclude<SwipeRole, "rest">, dotted: boolean, pitch: number, start: SwipePoint, bounds?: SwipeState["bounds"]): SwipeState;
export function startSwipeEntry(
  rememberedOrGlyph: SwipeRemembered | SwipeDuration,
  pitchOrRole: number | Exclude<SwipeRole, "rest">,
  startOrDotted: SwipePoint | boolean,
  boundsOrPitch?: SwipeState["bounds"] | number,
  legacyStart?: SwipePoint,
  legacyBounds?: SwipeState["bounds"],
): SwipeState {
  let remembered: SwipeRemembered;
  let pitch: number;
  let start: SwipePoint;
  let bounds: SwipeState["bounds"] | undefined;
  if (typeof rememberedOrGlyph === "string") {
    remembered = { glyph: rememberedOrGlyph, role: pitchOrRole as Exclude<SwipeRole, "rest">, dotted: startOrDotted as boolean };
    pitch = boundsOrPitch as number;
    start = legacyStart as SwipePoint;
    bounds = legacyBounds;
  } else {
    remembered = rememberedOrGlyph;
    pitch = pitchOrRole as number;
    start = startOrDotted as SwipePoint;
    bounds = boundsOrPitch as SwipeState["bounds"] | undefined;
  }
  const base = clampPitch(Math.round(Number.isFinite(pitch) ? pitch : SWIPE_MIDDLE_LINE));
  return {
    stage: "pitch", start, last: start, origin: start, turnOrigin: start, pitchBase: base, pitch: base,
    pitchPosition: base, pitchEdge: 0, pinned: [], pinArmed: true, settling: false,
    role: remembered.role, glyph: remembered.glyph, dotted: remembered.dotted,
    durationBase: swipeDurations.indexOf(remembered.glyph), durationStep: SWIPE.durationStep,
    bounds, dotArmed: true, stack: false, cancelHovered: false,
  };
}

export function swipeCancelPoint(state: SwipeState): SwipePoint {
  return { x: state.bounds?.width ? 58 : state.start.x, y: state.bounds?.width ? state.bounds.bottom - 13 : state.start.y };
}

export function roleOrigin(point: SwipePoint, bounds?: SwipeState["bounds"]): SwipePoint {
  if (!bounds) return point;
  return {
    x: bounds.width ? clamp(point.x, 54, bounds.width - 18 - SWIPE.roleSlot * 3) : point.x,
    y: clamp(point.y, bounds.top + (bounds.width ? SWIPE.headerHeight : 0) + 20 + SWIPE.enter, bounds.bottom - (bounds.width ? 36 : 0) - 20),
  };
}

export function durationOrigin(point: SwipePoint, base: number, spacing: number, bounds?: SwipeState["bounds"]): SwipePoint {
  if (!bounds) return point;
  const margin = bounds.width ? spacing / 2 + 2 : 16;
  return {
    x: bounds.width ? clamp(point.x, 78, bounds.width - SWIPE.stack - 48) : point.x,
    y: clamp(point.y, bounds.top + (bounds.width ? SWIPE.headerHeight : 0) + margin + (swipeDurations.length - 1 - base) * spacing,
      bounds.bottom - (bounds.width ? 36 : 0) - margin - base * spacing),
  };
}

export function durationSpacing(base: number, y: number, bounds?: SwipeState["bounds"]) {
  if (!bounds) return SWIPE.durationStep;
  if (bounds.width) {
    const available = bounds.bottom - bounds.top - SWIPE.headerHeight - 36 - 8;
    return clamp(Math.floor(available / swipeDurations.length), SWIPE.minDurationStep, SWIPE.durationStep);
  }
  const margin = 14;
  const below = base > 0 ? (bounds.bottom - y - margin) / base : Infinity;
  const longer = swipeDurations.length - 1 - base;
  const above = longer > 0 ? (y - bounds.top - margin) / longer : Infinity;
  return clamp(Math.floor(Math.min(below, above)), SWIPE.minDurationStep, SWIPE.durationStep);
}

export function moveSwipeEntry(state: SwipeState, point: SwipePoint): SwipeState {
  const next: SwipeState = { ...state, last: point, pinned: [...state.pinned] };
  const cancel = swipeCancelPoint(state);
  next.cancelHovered = next.stage !== "pitch" && Math.hypot(point.x - cancel.x, point.y - cancel.y) <= SWIPE.cancelRadius;
  if (next.cancelHovered) return next;
  if (next.settling) {
    next.settling = Math.abs(point.x - next.origin.x) > 16 || Math.abs(point.y - next.origin.y) > 14;
    next.turnOrigin = point;
    return next;
  }
  const dx = point.x - next.origin.x, dy = point.y - next.origin.y;
  if (next.stage === "pitch") {
    next.pitchPosition = clampPitch(next.pitchPosition + (point.y - state.last.y) / SWIPE.pitchStep);
    next.pitch = Math.round(next.pitchPosition);
    next.pitchEdge = !next.bounds ? 0 : point.y <= next.bounds.top + SWIPE.edgeZone && point.y < state.last.y ? -1
      : point.y >= next.bounds.bottom - SWIPE.edgeZone && point.y > state.last.y ? 1
        : point.y === state.last.y ? next.pitchEdge : 0;
    if (dx <= -SWIPE.pin && next.pinArmed) {
      if (!next.pinned.includes(next.pitch)) next.pinned.push(next.pitch);
      next.pinArmed = false;
    } else if (dx >= 0) next.pinArmed = true;
    const turnX = point.x - next.turnOrigin.x, turnY = Math.abs(point.y - next.turnOrigin.y);
    const rightTurn = turnX >= SWIPE.enter && turnX >= turnY * SWIPE.directionRatio;
    if (turnY >= SWIPE.directionSlop && turnX < turnY * SWIPE.directionRatio) next.turnOrigin = point;
    if (rightTurn) {
      next.stage = "role"; next.origin = roleOrigin(point, next.bounds); next.turnOrigin = point;
      next.settling = Math.hypot(next.origin.x - point.x, next.origin.y - point.y) > 16;
      next.role = swipeRoles[0];
    }
    return next;
  }
  if (next.stage === "role") {
    if (dx < -SWIPE.back) {
      return { ...next, stage: "pitch", origin: { x: point.x + SWIPE.pin, y: point.y }, turnOrigin: point,
        pitchPosition: next.pitch, pitchEdge: 0, pinArmed: false };
    }
    next.role = swipeRoles[clamp(Math.round(dx / SWIPE.roleSlot), 0, swipeRoles.length - 1)];
    const turnX = Math.abs(point.x - next.turnOrigin.x), turnUp = next.turnOrigin.y - point.y;
    const upTurn = turnUp >= SWIPE.enter && turnUp >= turnX * SWIPE.directionRatio;
    if (turnX >= SWIPE.directionSlop && turnUp < turnX * SWIPE.directionRatio) next.turnOrigin = point;
    if (upTurn) {
      next.stage = "duration"; next.durationBase = swipeDurations.indexOf(next.glyph);
      next.durationStep = durationSpacing(next.durationBase, point.y, next.bounds);
      next.origin = durationOrigin(point, next.durationBase, next.durationStep, next.bounds);
      next.turnOrigin = point; next.settling = Math.hypot(next.origin.x - point.x, next.origin.y - point.y) > 16;
      next.dotArmed = true; next.stack = false;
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

export function advanceSwipePitchAtEdge(state: SwipeState): SwipeState {
  if (state.stage !== "pitch" || !state.bounds) return state;
  const { top, bottom } = state.bounds;
  const direction = state.last.y <= top + SWIPE.edgeZone && state.pitchEdge === -1 ? -1
    : state.last.y >= bottom - SWIPE.edgeZone && state.pitchEdge === 1 ? 1 : 0;
  if (!direction) return state;
  const pitch = clampPitch(state.pitch + direction);
  return pitch === state.pitch ? state : { ...state, pitch, pitchPosition: pitch };
}

export function swipePreviewLayout(width: number, top: number, bottom: number, anchor: SwipePoint = { x: width / 2, y: bottom }) {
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

export function finishSwipeEntry(state: SwipeState): SwipeResult | null {
  if (state.cancelHovered) return null;
  if (state.role === "rest") return { glyph: `rest-${state.glyph}`, role: "normal", dotted: state.dotted, pitches: [], finish: "advance" };
  const pitches = [state.pitch, ...state.pinned.filter((pitch) => pitch !== state.pitch)];
  return { glyph: state.glyph, role: state.role, dotted: state.dotted, pitches, finish: state.stack ? "stack" : "advance" };
}

export function rememberSwipeEntry(previous: SwipeRemembered, result: SwipeResult): SwipeRemembered {
  const glyph = result.glyph.replace(/^rest-/, "") as SwipeDuration;
  return { glyph, dotted: result.dotted, role: result.glyph.startsWith("rest-") ? previous.role : result.role };
}
